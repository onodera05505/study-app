import { AsyncLocalStorage } from 'node:async_hooks'
import { type ChildProcess, execFileSync, spawn } from 'node:child_process'
import { appendFileSync } from 'node:fs'
import { chmod, cp, mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { availableParallelism, tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { Unanswerable, type Answer } from './protocol'

export const REPO_ROOT = resolve(import.meta.dirname, '../../..')

export type Shadow = {
  root: string
  path: (rel: string) => string
  write: (rel: string, content: string) => Promise<void>
  cleanup: () => Promise<void>
}

export function cleanupDeferred(): boolean {
  return process.env.CONTRACT_ADAPTER_SWEEPER === String(process.pid)
}

export async function shadowRoot(options: { copy?: string[]; files?: Record<string, string> } = {}): Promise<Shadow> {
  const root = await mkdtemp(join(tmpdir(), `contract-adapter-${process.pid}-`))
  const path = (rel: string) => join(root, rel)
  const write = async (rel: string, content: string) => {
    await mkdir(dirname(path(rel)), { recursive: true })
    await writeFile(path(rel), content)
  }
  for (const rel of options.copy ?? []) {
    await mkdir(dirname(path(rel)), { recursive: true })
    await cp(join(REPO_ROOT, rel), path(rel), { recursive: true })
  }
  for (const [rel, content] of Object.entries(options.files ?? {})) await write(rel, content)
  return { root, path, write, cleanup: () => (cleanupDeferred() ? Promise.resolve() : rm(root, { recursive: true, force: true })) }
}

export async function fakeCommands(shadow: Shadow, commands: Record<string, string>): Promise<NodeJS.ProcessEnv> {
  const bin = shadow.path('.fake-bin')
  await mkdir(bin, { recursive: true })
  for (const [name, body] of Object.entries(commands)) {
    const file = join(bin, name)
    await writeFile(file, `#!/bin/sh\n${body}\n`)
    await chmod(file, 0o755)
  }
  return { ...process.env, PATH: `${bin}:${process.env.PATH ?? ''}` }
}

export type ToolRun = { code: number; stdout: string; stderr: string }

const live = new Set<ChildProcess>()

function killGroup(child: ChildProcess): void {
  if (child.pid === undefined) return
  try {
    process.kill(-child.pid, 'SIGKILL')
  } catch {
  }
}

export function stopChildren(): void {
  for (const child of live) killGroup(child)
  live.clear()
}

function ancestors(): number[] {
  const found: number[] = []
  let pid = process.ppid
  while (pid > 1 && found.length < 32) {
    found.push(pid)
    try {
      pid = Number(execFileSync('ps', ['-o', 'ppid=', '-p', String(pid)], { encoding: 'utf8' }).trim())
    } catch {
      break
    }
  }
  return found
}

function alive(pid: number): boolean {
  try {
    process.kill(pid, 0)
    return true
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === 'EPERM'
  }
}

export function bindToCaller(intervalMs = 200): void {
  const watched = ancestors()
  const lost = (code: number) => {
    stopChildren()
    process.exit(code)
  }
  const timer = setInterval(() => {
    if (watched.some((pid) => !alive(pid))) {
      process.stderr.write('受け渡し役を起こした側が居なくなった。子を止めて終える\n')
      lost(1)
    }
  }, intervalMs)
  timer.unref()
  for (const signal of ['SIGTERM', 'SIGINT', 'SIGHUP'] as const) process.on(signal, () => lost(1))
  process.on('exit', stopChildren)
}

let running = 0
const waiting: Array<() => void> = []
const LIMIT = Math.max(2, availableParallelism())

async function slot<T>(body: () => Promise<T>): Promise<T> {
  if (running >= LIMIT) await new Promise<void>((resolve) => waiting.push(resolve))
  running++
  try {
    return await body()
  } finally {
    running--
    waiting.shift()?.()
  }
}

const RECORDING_SCALE = process.env.NODE_V8_COVERAGE ? 4 : 1

export function runTool(
  command: string[],
  options: { cwd?: string; env?: NodeJS.ProcessEnv; input?: string; timeoutMs?: number } = {},
): Promise<ToolRun> {
  const limitMs = (options.timeoutMs ?? 60_000) * RECORDING_SCALE
  return slot(
    () =>
      new Promise<ToolRun>((resolvePromise, reject) => {
        const child = spawn(command[0], command.slice(1), {
          cwd: options.cwd ?? REPO_ROOT,
          env: options.env ?? process.env,
          stdio: ['pipe', 'pipe', 'pipe'],
          detached: true,
        })
        live.add(child)
        let stdout = ''
        let stderr = ''
        child.stdout.on('data', (chunk) => (stdout += chunk))
        child.stderr.on('data', (chunk) => (stderr += chunk))
        const timer = setTimeout(() => {
          killGroup(child)
          live.delete(child)
          reject(new Unanswerable(`道具が ${limitMs} ms で応えない: ${command.join(' ')}`))
        }, limitMs)
        child.on('error', (error) => {
          clearTimeout(timer)
          live.delete(child)
          reject(new Unanswerable(`道具を起動できない: ${command.join(' ')}: ${error.message}`))
        })
        child.on('exit', () => {
          killGroup(child)
        })
        child.on('close', (code) => {
          clearTimeout(timer)
          live.delete(child)
          resolvePromise({ code: code ?? 1, stdout, stderr })
        })
        child.stdin.on('error', () => {})
        child.stdin.end(options.input ?? '')
      }),
  )
}

export function toolErrorCode(stdout: string): string | null {
  const read = (text: string): string | null => {
    try {
      const code = (JSON.parse(text) as { error?: { code?: unknown } })?.error?.code
      return typeof code === 'string' && code.length > 0 ? code : null
    } catch {
      return null
    }
  }
  const whole = read(stdout.trim())
  if (whole !== null) return whole
  const lines = stdout.split('\n').filter((line) => line.trim() !== '')
  return lines.length > 0 ? read(lines[lines.length - 1]) : null
}

export function toolAnswer(run: ToolRun, response: (run: ToolRun) => Record<string, unknown>): Answer {
  const code = toolErrorCode(run.stdout)
  if (code !== null) return { error: code }
  if (run.code === 0) return { response: response(run) }
  return unnamedStop(run)
}

export function unnamedStop(run: ToolRun): Answer {
  const tail = (run.stderr || run.stdout).trim().split('\n').slice(-2).join(' / ').slice(0, 200)
  for (const [what, text] of [['標準出力', run.stdout], ['標準エラー', run.stderr]] as const) {
    const last = text.trim().split('\n').slice(-8)
    noteForExample(`道具の${what}の末尾 ${last.length} 行（終了の状態 ${run.code}）:\n${last.map((l) => `  | ${l}`).join('\n')}`)
  }
  if (/Traceback \(most recent call last\)/.test(run.stderr)) {
    throw new Unanswerable(`道具が名前の無い例外で止まった（終了の状態 ${run.code}）: ${tail}`)
  }
  process.stderr.write(`  道具が名前を出さずに止まった（終了の状態 ${run.code}）: ${tail}\n`)
  return { response: { unnamedStop: { exitCode: run.code, stderr: tail } } }
}

export const answering = new AsyncLocalStorage<string>()

export function noteForExample(text: string): void {
  const file = process.env.CONTRACT_ADAPTER_NOTES
  if (!file) return
  const head = answering.getStore() ?? '（実例の外）'
  const lines = text.split('\n').filter((line) => line.trim() !== '')
  try {
    appendFileSync(file, lines.map((line) => `${head}\t${line}\n`).join(''))
  } catch {
  }
}
