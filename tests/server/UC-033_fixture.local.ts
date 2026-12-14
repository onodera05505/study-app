import { spawn, spawnSync } from 'node:child_process'
import { closeSync, cpSync, mkdirSync, openSync, mkdtempSync, readdirSync, readFileSync, statSync, symlinkSync, writeFileSync } from 'node:fs'
import { rm } from 'node:fs/promises'
import { createServer, type Server } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseStrictYaml } from '../../.harness/tools/_shared/strict-yaml.mjs'

export const ROOT = join(fileURLToPath(new URL('.', import.meta.url)), '..', '..')

const temps: string[] = []
const tempDir = (name: string) => {
  const dir = mkdtempSync(join(tmpdir(), `uc033-${name}-`))
  temps.push(dir)
  return dir
}

export async function removeTemps(): Promise<void> {
  await Promise.all(temps.splice(0).map((dir) => rm(dir, { recursive: true, force: true })))
}

type Json = Record<string, unknown>
export type Example = { request?: unknown; response?: unknown; error?: string; [k: string]: unknown }
export type Operation = Json & { owned?: boolean; auth?: string; examples?: Record<string, Example> }
export type Contract = { uc: string; status: string; file: string; operations: Record<string, Operation> }

const contractFiles = (dir: string): string[] =>
  readdirSync(dir).flatMap((name) => {
    const p = join(dir, name)
    if (statSync(p).isDirectory()) return contractFiles(p)
    return name === 'contract.yaml' && /^UC-\d{3}/.test(dir.split('/').pop() ?? '') ? [p] : []
  })

export const CONTRACTS: Contract[] = contractFiles(join(ROOT, 'docs', 'goals')).map((file) => {
  const { root, problems } = parseStrictYaml(readFileSync(file, 'utf8')) as { root: Json; problems: unknown[] }
  if (problems.length) throw new Error(`${file} を読めない: ${JSON.stringify(problems)}`)
  return {
    uc: String(root['x-uc']),
    status: String(root['x-status']),
    file,
    operations: (root.operations ?? {}) as Record<string, Operation>,
  }
})

const contractOf = (uc: string) => {
  const c = CONTRACTS.find((x) => x.uc === uc)
  if (!c) throw new Error(`${uc} の契約が無い`)
  return c
}

export function realOp(uc: string, op: string): Operation {
  const o = contractOf(uc).operations[op]
  if (!o) throw new Error(`${uc} の契約に ${op} が無い`)
  return structuredClone(o)
}

export function realExample(uc: string, op: string, name: string): Example {
  const e = realOp(uc, op).examples?.[name]
  if (!e) throw new Error(`${uc} ${op} に実例 ${name} が無い`)
  return e
}

export function opWith(uc: string, op: string, examples: Record<string, Example>, over: Partial<Operation> = {}): Operation {
  return { ...realOp(uc, op), ...over, examples }
}

export type ExampleKey = { uc: string; operation: string; case: string }
export const keyOf = (e: ExampleKey) => `${e.uc} ${e.operation}.${e.case}`

export function ownedFixedExamples(): ExampleKey[] {
  return CONTRACTS.filter((c) => c.status === 'fixed').flatMap((c) =>
    Object.entries(c.operations)
      .filter(([, o]) => o.owned !== false)
      .flatMap(([operation, o]) => Object.keys(o.examples ?? {}).map((name) => ({ uc: c.uc, operation, case: name }))),
  )
}

export type ShadowContract = { uc: string; status?: 'fixed' | 'draft'; operations: Record<string, Operation> }

const writeGoals = (goals: string, contracts: ShadowContract[]) => {
  contracts.forEach((c, i) => {
    const dir = join(goals, `GOAL-99-shadow`, `${c.uc}-shadow-${i + 1}`)
    mkdirSync(dir, { recursive: true })
    const text = [`x-uc: ${c.uc}`, `x-status: ${c.status ?? 'fixed'}`, `operations: ${JSON.stringify(c.operations)}`, ''].join('\n')
    writeFileSync(join(dir, 'contract.yaml'), text)
  })
}

export function shadowSpec(contracts: ShadowContract[]): string {
  return shadowRoot({ contracts, tools: {} })
}

export function shadowRoot(opts: { contracts: ShadowContract[]; tools: Record<string, string> }): string {
  const root = join(tempDir('root'), 'root')
  mkdirSync(root)
  const skip = new Set(['.git', 'docs', 'scripts', 'harness.config.json'])
  for (const name of readdirSync(ROOT)) if (!skip.has(name)) symlinkSync(join(ROOT, name), join(root, name))
  for (const name of ['harness.config.json']) cpSync(join(ROOT, name), join(root, name))
  mkdirSync(join(root, 'docs'))
  for (const name of readdirSync(join(ROOT, 'docs'))) if (name !== 'goals') symlinkSync(join(ROOT, 'docs', name), join(root, 'docs', name))
  writeGoals(join(root, 'docs', 'goals'), opts.contracts)
  mkdirSync(join(root, 'scripts'))
  for (const name of readdirSync(join(ROOT, 'scripts'))) {
    if (name in opts.tools) continue
    if (name === 'contract_adapter') cpSync(join(ROOT, 'scripts', name), join(root, 'scripts', name), { recursive: true })
    else symlinkSync(join(ROOT, 'scripts', name), join(root, 'scripts', name))
  }
  for (const [name, body] of Object.entries(opts.tools)) writeFileSync(join(root, 'scripts', name), body)
  trackLikeRepository(root, Object.keys(opts.tools).map((name) => `scripts/${name}`))
  return root
}

function git(cwd: string, args: string[], input?: string): string {
  const r = spawnSync('git', args, {
    cwd,
    input,
    encoding: 'utf8',
    maxBuffer: 256 * 1024 * 1024,
    env: { ...process.env, GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1' },
  })
  if (r.status !== 0) throw new Error(`git ${args.join(' ')} が通らない: ${r.stderr}`)
  return r.stdout
}

function trackLikeRepository(root: string, extra: string[]): void {
  git(root, ['init', '-q'])
  git(root, ['update-index', '-z', '--index-info'], git(ROOT, ['ls-files', '-s', '-z']))
  if (extra.length) git(root, ['add', '-f', '--', ...extra])
}

export type Verdict = ExampleKey & { verdict: 'pass' | 'fail' | 'skip'; detail?: string }
export type ContractRunResult = {
  code: number
  stdout: string
  stderr: string
  results: Verdict[] | null
  summary: { pass: number; fail: number; skip: number } | null
  seconds: number
  notes: string
}

export const RUN_TIMEOUT_S = 300
export const limitMsFor = (timeoutS: number) => (timeoutS + 30) * 1000
export const runsTestMs = (runs = 1) => runs * limitMsFor(RUN_TIMEOUT_S) + 30_000

const timeoutOf = (args: string[]): number | undefined => {
  for (let i = 0; i < args.length; i++) {
    if (args[i] === '--timeout') return Number(args[i + 1])
    if (args[i].startsWith('--timeout=')) return Number(args[i].slice('--timeout='.length))
  }
  return undefined
}

export function contractRun(args: string[], opts: { env?: Record<string, string>; limitMs?: number } = {}): Promise<ContractRunResult> {
  const given = timeoutOf(args)
  if (given === undefined) args = [...args, '--timeout', String(RUN_TIMEOUT_S)]
  const limitMs = opts.limitMs ?? limitMsFor(given ?? RUN_TIMEOUT_S)
  const started = Date.now()
  const outFile = join(tempDir('stdout'), 'stdout.txt')
  const notesFile = join(tempDir('notes'), 'notes.txt')
  writeFileSync(notesFile, '')
  const outFd = openSync(outFile, 'w')
  return new Promise((resolve) => {
    const child = spawn('npm', ['run', '--silent', 'contract-run', '--', ...args], {
      cwd: ROOT,
      env: { ...process.env, npm_config_update_notifier: 'false', NO_UPDATE_NOTIFIER: '1', CONTRACT_ADAPTER_NOTES: notesFile, ...opts.env },
      stdio: ['ignore', outFd, 'pipe'],
    })
    let stderr = ''
    child.stderr?.on('data', (chunk) => (stderr += chunk))
    let killed = false
    const timer = setTimeout(() => {
      killed = true
      child.kill('SIGKILL')
    }, limitMs)
    let done = false
    const finish = (exitCode: number | null) => {
      if (done) return
      done = true
      clearTimeout(timer)
      closeSync(outFd)
      const stdout = readFileSync(outFile, 'utf8')
      const code = killed ? -1 : (exitCode ?? 1)
      type Parsed = { results?: Verdict[]; summary?: ContractRunResult['summary'] }
      const parsed = ((): Parsed | null => {
        try {
          return JSON.parse(stdout) as Parsed
        } catch {
          return null
        }
      })()
      resolve({
        code,
        stdout,
        stderr,
        results: Array.isArray(parsed?.results) ? parsed.results : null,
        summary: parsed?.summary ?? null,
        seconds: (Date.now() - started) / 1000,
        notes: readFileSync(notesFile, 'utf8'),
      })
    }
    child.on('error', (error) => {
      stderr += `\n${error.message}`
      finish(1)
    })
    child.on('close', (exitCode) => finish(exitCode))
  })
}

export const verdictOf = (run: ContractRunResult, k: ExampleKey) =>
  run.results?.find((r) => r.uc === k.uc && r.operation === k.operation && r.case === k.case)

export const tailOf = (run: ContractRunResult) => `${run.stdout}\n${run.stderr}`.split('\n').slice(-40).join('\n')

export function explainNotPassed(run: ContractRunResult, notPassed: Verdict[]): string {
  if (notPassed.length === 0) return ''
  const lines = [...(run.results === null ? run.stdout.split('\n') : []), ...run.stderr.split('\n')]
  const around = (needle: string) => {
    const hit = new Set<number>()
    lines.forEach((line, i) => {
      if (!line.includes(needle)) return
      for (let j = Math.max(0, i - 2); j <= Math.min(lines.length - 1, i + 2); j++) hit.add(j)
    })
    return [...hit].sort((x, y) => x - y).map((i) => `    | ${lines[i]}`)
  }
  const notes = run.notes.split('\n').filter((line) => line !== '')
  const parts = notPassed.map((r) => {
    const found = around(`${r.operation}.${r.case}`)
    const said = notes.filter((line) => line.startsWith(`${keyOf(r)}\t`) || line.includes(`${r.operation}.${r.case}`))
    return [
      `- ${r.verdict} ${keyOf(r)}  ${r.detail ?? ''}`,
      ...(said.length > 0
        ? ['  受け渡し役がこの実例について書いた行（CONTRACT_ADAPTER_NOTES）:', ...said.map((line) => `    | ${line.replace(/^[^\t]*\t/, '')}`)]
        : ['  受け渡し役がこの実例について書いた行は無い']),
      ...(found.length > 0
        ? ['  確かめの出力でこの実例を名指しする行:', ...found]
        : ['  確かめの出力にこの実例を名指しする行は無い（run cases は、正常に終わったアダプターの標準エラーを流さない）']),
    ].join('\n')
  })
  const stderrTail = run.stderr.split('\n').filter((l) => l.trim() !== '').slice(-20)
  return [
    `合わなかった実例 ${notPassed.length} 件（終了 ${run.code}）:`,
    ...parts,
    `確かめの標準エラーの末尾 ${stderrTail.length} 行:`,
    ...stderrTail.map((l) => `    | ${l}`),
  ].join('\n')
}

const NET_WITNESS = `const net = require('node:net')
const fs = require('node:fs')
const connect = net.Socket.prototype.connect
const LOCAL = new Set(['localhost', '127.0.0.1', '::1'])
net.Socket.prototype.connect = function (...args) {
  let o = args[0]
  if (Array.isArray(o)) o = o[0]
  let host = null
  let path = null
  if (o && typeof o === 'object') { host = o.host ?? (o.path ? null : 'localhost'); path = o.path ?? null }
  else if (typeof o === 'number') host = typeof args[1] === 'string' ? args[1] : 'localhost'
  else if (typeof o === 'string') path = o
  if (!path && host && !LOCAL.has(host)) {
    fs.appendFileSync(process.env.UC033_WITNESS_LOG, JSON.stringify({ via: 'node', to: host }) + '\\n')
    throw new Error('UC-033 のテストの囲い: 外への接続を断った ' + host)
  }
  return connect.apply(this, args)
}
`

export type Witness = {
  env: Record<string, string>
  sent: () => string[]
  close: () => Promise<void>
}

export async function openWitness(): Promise<Witness> {
  const dir = tempDir('witness')
  const log = join(dir, 'sent.jsonl')
  const guard = join(dir, 'witness.cjs')
  writeFileSync(log, '')
  writeFileSync(guard, NET_WITNESS)
  const record = (to: string) => writeFileSync(log, `${JSON.stringify({ via: 'proxy', to })}\n`, { flag: 'a' })
  const proxy: Server = createServer((req, res) => {
    record(`${req.method} ${req.url}`)
    res.writeHead(502).end()
  })
  proxy.on('connect', (req, socket) => {
    record(`CONNECT ${req.url}`)
    socket.end('HTTP/1.1 403 Forbidden\r\nContent-Length: 0\r\n\r\n')
  })
  await new Promise<void>((r) => proxy.listen(0, '127.0.0.1', r))
  const port = (proxy.address() as { port: number }).port
  const url = `http://127.0.0.1:${port}`
  return {
    env: {
      NODE_OPTIONS: `--require ${guard}`,
      UC033_WITNESS_LOG: log,
      NODE_USE_ENV_PROXY: '1',
      HTTPS_PROXY: url,
      HTTP_PROXY: url,
      ALL_PROXY: url,
      https_proxy: url,
      http_proxy: url,
      all_proxy: url,
      NO_PROXY: 'localhost,127.0.0.1,::1',
      no_proxy: 'localhost,127.0.0.1,::1',
      CLOUDFLARE_API_TOKEN: 'uc033-invalid-token-do-not-use',
      WRANGLER_SEND_METRICS: 'false',
      XDG_CONFIG_HOME: join(dir, 'xdg'),
    },
    sent: () =>
      readFileSync(log, 'utf8')
        .split('\n')
        .filter((l) => l.trim() !== ''),
    close: () => new Promise<void>((r) => proxy.close(() => r())),
  }
}
