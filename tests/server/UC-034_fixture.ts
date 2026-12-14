import { spawnSync } from 'node:child_process'
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, statSync, symlinkSync, writeFileSync } from 'node:fs'
import { rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, extname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseStrictYaml } from '../../.harness/tools/_shared/strict-yaml.mjs'

export const ROOT = join(fileURLToPath(new URL('.', import.meta.url)), '..', '..')
const TOOL = 'scripts/list_entries.ts'
const TSX = join(ROOT, 'node_modules', '.bin', 'tsx')
export const TABLE = 'scripts/entry_names.json'

export type Json = Record<string, any>
export type RouteLine = { kind: 'http'; method: string; path: string }
export type ToolLine = { kind: 'local-store'; name: string }

export type ListRun = {
  status: number | null
  stdout: string
  stderr: string
  lines: (Json | null)[]
  refusal: Json | undefined
}

const temps: string[] = []

export async function removeTemps(): Promise<void> {
  await Promise.all(temps.splice(0).map((dir) => rm(dir, { recursive: true, force: true })))
}

function readJsonLine(text: string): Json | null {
  try {
    const v = JSON.parse(text) as unknown
    return v !== null && typeof v === 'object' && !Array.isArray(v) ? (v as Json) : null
  } catch {
    return null
  }
}

function runAt(root: string): ListRun {
  const r = spawnSync(TSX, [join(root, TOOL)], { cwd: root, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, timeout: 120_000 })
  const stdout = r.stdout ?? ''
  const nonEmpty = stdout.split('\n').filter((l) => l.trim() !== '')
  const lines = nonEmpty.map(readJsonLine)
  const errorOf = (j: Json | null) => (j && j.error && typeof j.error === 'object' ? (j.error as Json) : undefined)
  const refusal = errorOf(readJsonLine(stdout.trim())) ?? errorOf(nonEmpty.length ? readJsonLine(nonEmpty[nonEmpty.length - 1]) : null)
  return { status: r.status, stdout, stderr: r.stderr ?? '', lines, refusal }
}

export const runReal = (): ListRun => runAt(ROOT)

export const tailOf = (r: ListRun) => `終了 ${r.status}\n${r.stdout}\n${r.stderr}`.split('\n').slice(-30).join('\n')

export const entriesOf = (r: ListRun): Json[] => r.lines.filter((l): l is Json => l !== null && typeof l.kind === 'string')
export const routesOf = (r: ListRun): RouteLine[] => entriesOf(r).filter((l) => l.kind === 'http') as RouteLine[]
export const toolsOf = (r: ListRun): ToolLine[] => entriesOf(r).filter((l) => l.kind === 'local-store') as ToolLine[]
export const routeKey = (l: { method: string; path: string }) => `${l.method} ${l.path}`

export function expectListed(r: ListRun, expectFn: (v: unknown, m?: string) => any) {
  expectFn(r.status, tailOf(r)).toBe(0)
  for (const [i, l] of r.lines.entries()) {
    expectFn(l, `${i + 1} 行目が JSON のオブジェクトでない:\n${tailOf(r)}`).not.toBeNull()
    const keys = Object.keys(l!).sort()
    if (l!.kind === 'http') expectFn(keys, `${i + 1} 行目`).toEqual(['kind', 'method', 'path'])
    else expectFn([l!.kind, keys], `${i + 1} 行目`).toEqual(['local-store', ['kind', 'name']])
  }
}

export function expectRefused(r: ListRun, code: string, expectFn: (v: unknown, m?: string) => any) {
  expectFn(r.status, tailOf(r)).not.toBe(0)
  expectFn(r.refusal?.code, tailOf(r)).toBe(code)
  expectFn(String(r.refusal?.reason ?? '').length, tailOf(r)).toBeGreaterThan(0)
  expectFn(entriesOf(r), `入口を出した:\n${tailOf(r)}`).toEqual([])
}

export const sourceExtensions = (): string[] =>
  (JSON.parse(readFileSync(join(ROOT, 'harness.config.json'), 'utf8')) as Json).source.extensions as string[]

export const camelName = (file: string): string => {
  const base = file.slice(0, file.length - extname(file).length)
  return base.replace(/[_-]+([A-Za-z0-9])/g, (_m, c: string) => c.toUpperCase())
}

export const tableKey = (relFromScripts: string) => relFromScripts

export function fixedInboundWires(): Array<{ uc: string; operation: string; method: string; path: string }> {
  const goals = join(ROOT, 'docs', 'goals')
  const out: Array<{ uc: string; operation: string; method: string; path: string }> = []
  for (const goal of readdirSync(goals)) {
    const gdir = join(goals, goal)
    if (!statSync(gdir).isDirectory() || goal.startsWith('.') || goal.startsWith('_')) continue
    for (const uc of readdirSync(gdir)) {
      const file = join(gdir, uc, 'contract.yaml')
      if (!existsSync(file)) continue
      const { root } = parseStrictYaml(readFileSync(file, 'utf8')) as { root: Json }
      if (root['x-status'] !== 'fixed') continue
      for (const [operation, op] of Object.entries((root.operations ?? {}) as Record<string, Json>)) {
        if (op.transport !== 'http' || op.direction !== 'inbound' || !op.wire) continue
        out.push({ uc: String(root['x-uc']), operation, method: String(op.wire.method), path: String(op.wire.path) })
      }
    }
  }
  return out
}

export const honoApp = (lines: string[]) => [`import { Hono } from 'hono'`, `const app = new Hono()`, ...lines, `export default app`, ''].join('\n')

export const throwingApp = `throw new Error('UC-034 のテストの仕込み: 読み込めない app')\nexport default {}\n`

export type ShadowOptions = {
  learningApp?: string
  portalApp?: string
  scripts?: Record<string, string>
  nested?: Record<string, string>
  table?: string | Json | null
}

function linkChildren(from: string, to: string, except: Set<string>) {
  mkdirSync(to, { recursive: true })
  for (const name of readdirSync(from)) if (!except.has(name)) symlinkSync(join(from, name), join(to, name))
}

export function entryShadow(opts: ShadowOptions = {}): string {
  if (opts.scripts !== undefined && opts.table === undefined) throw new Error('仕込み: 直下のファイルを差し替えるときは、名前の表も決める（null で置かない）')
  const base = mkdtempSync(join(tmpdir(), 'uc034-'))
  temps.push(base)
  const root = join(base, 'root')
  linkChildren(ROOT, root, new Set(['.git', 'src', 'portal', 'scripts', 'harness.config.json']))
  cpSync(join(ROOT, 'harness.config.json'), join(root, 'harness.config.json'))
  linkChildren(join(ROOT, 'src'), join(root, 'src'), new Set(['server']))
  linkChildren(join(ROOT, 'src', 'server'), join(root, 'src', 'server'), new Set(['index.ts']))
  linkChildren(join(ROOT, 'portal'), join(root, 'portal'), new Set(['src']))
  linkChildren(join(ROOT, 'portal', 'src'), join(root, 'portal', 'src'), new Set(['index.ts']))
  if (opts.learningApp === undefined) symlinkSync(join(ROOT, 'src', 'server', 'index.ts'), join(root, 'src', 'server', 'index.ts'))
  else writeFileSync(join(root, 'src', 'server', 'index.ts'), opts.learningApp)
  if (opts.portalApp === undefined) symlinkSync(join(ROOT, 'portal', 'src', 'index.ts'), join(root, 'portal', 'src', 'index.ts'))
  else writeFileSync(join(root, 'portal', 'src', 'index.ts'), opts.portalApp)

  const scripts = join(root, 'scripts')
  mkdirSync(scripts)
  for (const name of readdirSync(join(ROOT, 'scripts'))) {
    const src = join(ROOT, 'scripts', name)
    const isDir = statSync(src).isDirectory()
    if (`scripts/${name}` === TOOL || `scripts/${name}` === TABLE) continue
    if (isDir) symlinkSync(src, join(scripts, name))
    else if (opts.scripts === undefined) symlinkSync(src, join(scripts, name))
  }
  if (existsSync(join(ROOT, TOOL))) cpSync(join(ROOT, TOOL), join(root, TOOL))
  for (const [name, body] of Object.entries(opts.scripts ?? {})) writeFileSync(join(scripts, name), body)
  for (const [rel, body] of Object.entries(opts.nested ?? {})) {
    const target = join(scripts, rel)
    const top = rel.split('/')[0]
    if (existsSync(join(ROOT, 'scripts', top))) throw new Error(`仕込み: scripts/${top} はリポジトリにあるので、別の名前のディレクトリに置く`)
    mkdirSync(dirname(target), { recursive: true })
    writeFileSync(target, body)
  }
  if (opts.table === undefined) {
    if (existsSync(join(ROOT, TABLE))) cpSync(join(ROOT, TABLE), join(root, TABLE))
  } else if (opts.table !== null) {
    writeFileSync(join(root, TABLE), typeof opts.table === 'string' ? opts.table : JSON.stringify(opts.table, null, 2))
  }
  return root
}

export const runShadow = (opts: ShadowOptions = {}): ListRun => runAt(entryShadow(opts))

