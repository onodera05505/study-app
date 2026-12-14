import { spawn } from 'node:child_process'
import { existsSync, readdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { blockedAttempts, sealOutside } from './kit/outside'
import { answering, bindToCaller, noteForExample } from './kit/tool'
import type { Answer, ExampleLine, Handler } from './kit/protocol'

const HANDLERS_DIR = join(import.meta.dirname, 'handlers')

const say = (text: string) => process.stderr.write(`${text}\n`)
const label = (line: ExampleLine) => `${line.uc} ${line.operation}.${line.case}`

async function readStdin(): Promise<string> {
  const chunks: Buffer[] = []
  for await (const chunk of process.stdin) chunks.push(chunk as Buffer)
  return Buffer.concat(chunks).toString('utf8')
}

async function loadHandler(uc: string): Promise<Handler | null> {
  const files = existsSync(HANDLERS_DIR)
    ? readdirSync(HANDLERS_DIR).filter((name) => name === `${uc}.ts` || (name.startsWith(`${uc}.`) && name.endsWith('.ts')))
    : []
  if (files.length === 0) return null
  const merged: Handler = { uc, operations: {} }
  const parallel = new Set<string>()
  for (const name of files.sort()) {
    const handler = ((await import(pathToFileURL(join(HANDLERS_DIR, name)).href)) as { default?: Handler }).default
    if (!handler || handler.uc !== uc) throw new Error(`handlers/${name} の default export が ${uc} の受け持ちでない`)
    for (const [operation, run] of Object.entries(handler.operations)) {
      if (merged.operations[operation]) throw new Error(`${uc} の操作 ${operation} を 2 つのファイルが受け持っている（handlers/${name}）`)
      merged.operations[operation] = run
      if (handler.parallel) parallel.add(operation)
    }
    if (handler.ownProcess) merged.ownProcess = true
  }
  merged.parallelOperations = parallel
  return merged
}

function inOwnProcess(uc: string, lines: ExampleLine[], failed: string[]): Promise<void> {
  return new Promise((resolve) => {
    const child = spawn(process.execPath, [...process.execArgv, fileURLToPath(import.meta.url)], {
      env: { ...process.env, CONTRACT_ADAPTER_ONLY: uc },
      stdio: ['pipe', 'pipe', 'inherit'],
    })
    const answered = new Set<number>()
    let buffer = ''
    child.stdout.setEncoding('utf8')
    child.stdout.on('data', (chunk: string) => {
      buffer += chunk
      let at: number
      while ((at = buffer.indexOf('\n')) >= 0) {
        const text = buffer.slice(0, at)
        buffer = buffer.slice(at + 1)
        if (text.trim() === '') continue
        try {
          answered.add((JSON.parse(text) as { id: number }).id)
        } catch {
          continue
        }
        process.stdout.write(`${text}\n`)
      }
    })
    child.on('close', (code) => {
      for (const line of lines) if (!answered.has(line.id)) failed.push(`${label(line)}: ${uc} の受け渡し役のプロセスが答えずに終えた（終了の状態 ${code}）`)
      resolve()
    })
    child.stdin.on('error', () => {})
    child.stdin.end(lines.map((line) => JSON.stringify(line)).join('\n'))
  })
}

export async function answerContractExamples(input: string): Promise<number> {
  sealOutside()
  if (process.env.CONTRACT_ADAPTER_NOTES) {
    const write = process.stderr.write.bind(process.stderr) as (...args: unknown[]) => boolean
    process.stderr.write = ((chunk: unknown, ...rest: unknown[]) => {
      noteForExample(typeof chunk === 'string' ? chunk : Buffer.from(chunk as Uint8Array).toString('utf8'))
      return write(chunk, ...rest)
    }) as typeof process.stderr.write
  }
  const lines: ExampleLine[] = []
  const refused: string[] = []
  input.split('\n').forEach((text, index) => {
    if (text.trim() === '') return
    try {
      lines.push(JSON.parse(text) as ExampleLine)
    } catch {
      refused.push(`${index + 1} 行目が JSON として読めない: ${text.slice(0, 80)}`)
    }
  })

  const handlers = new Map<string, Handler | null>()
  for (const uc of new Set(lines.map((line) => line.uc))) handlers.set(uc, await loadHandler(uc))
  for (const line of lines) {
    const handler = handlers.get(line.uc)
    if (!handler) refused.push(`受け持ちの無い UC: ${label(line)}（handlers/${line.uc}.ts が無い）`)
    else if (!handler.operations[line.operation]) refused.push(`受け持ちの無い操作: ${label(line)}`)
  }
  if (refused.length > 0) {
    say(`INVALID_INPUT: 当たる入口の無い行が ${refused.length} 件ある。どの実例も回さない`)
    for (const text of refused.slice(0, 18)) say(`  ${text}`)
    return 2
  }

  const failed: string[] = []
  const answer = async (line: ExampleLine) => {
    say(`▶ ${label(line)}`)
    let result: Answer
    try {
      result = await answering.run(label(line), () => handlers.get(line.uc)!.operations[line.operation](line))
    } catch (error) {
      failed.push(`${label(line)}: ${error instanceof Error ? error.message : String(error)}`)
      return
    }
    process.stdout.write(`${JSON.stringify({ id: line.id, ...result })}\n`)
  }

  const only = process.env.CONTRACT_ADAPTER_ONLY
  const elsewhere = only ? [] : lines.filter((line) => handlers.get(line.uc)!.ownProcess)
  const here = lines.filter((line) => !elsewhere.includes(line))
  const isParallel = (line: ExampleLine) => handlers.get(line.uc)!.parallelOperations?.has(line.operation) ?? false
  const serial = here.filter((line) => !isParallel(line))
  const parallel = here.filter(isParallel)
  const lanes = [...new Set(elsewhere.map((line) => line.uc))].map((uc) => inOwnProcess(uc, elsewhere.filter((line) => line.uc === uc), failed))
  const runSerial = async () => {
    for (const line of serial) await answer(line)
  }
  await Promise.all([runSerial(), ...parallel.map(answer), ...lanes])

  const attempts = blockedAttempts()
  if (attempts.length > 0) say(`外へ出ようとして塞いだ要求が ${attempts.length} 件: ${[...new Set(attempts)].slice(0, 3).join(' / ')}`)
  if (failed.length > 0) {
    say(`実装に渡せなかった実例が ${failed.length} 件（答えを返していない）:`)
    for (const text of failed.slice(-18)) say(`  ${text}`)
    return 1
  }
  return 0
}

function sweepOwnShadowsAtExit(): void {
  const sweep = 'while kill -0 "$1" 2>/dev/null; do sleep 1; done; rm -rf -- "$2"/contract-adapter-"$1"-*'
  spawn('/bin/sh', ['-c', sweep, 'contract-adapter-sweep', String(process.pid), tmpdir()], { detached: true, stdio: 'ignore' }).unref()
  process.env.CONTRACT_ADAPTER_SWEEPER = String(process.pid)
}

sweepOwnShadowsAtExit()
bindToCaller()
process.exitCode = await answerContractExamples(await readStdin())
setTimeout(() => process.exit(), 2000).unref()
