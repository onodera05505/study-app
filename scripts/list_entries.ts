import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { dirname, extname, join, relative, resolve, sep } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const TOOLS_DIR = 'scripts'
const NAMES_TABLE = 'scripts/entry_names.json'
const APPS = ['src/server/index.ts', 'portal/src/index.ts']

type Entry = { kind: 'http'; method: string; path: string } | { kind: 'local-store'; name: string }

class Refused extends Error {
  constructor(
    readonly code: string,
    readonly reason: string,
    readonly detail: Record<string, unknown> = {},
  ) {
    super(reason)
  }
}

function errorCodes(): Record<string, string> {
  return JSON.parse(readFileSync(join(ROOT, 'src', 'shared', 'error-codes.json'), 'utf8')) as Record<string, string>
}

function code(name: string): string {
  const value = errorCodes()[name]
  if (typeof value !== 'string') throw new Error(`断りの種類の名前 ${name} が src/shared/error-codes.json に無い`)
  return value
}

function toContractPath(path: string): string {
  let out = ''
  let i = 0
  while (i < path.length) {
    const m = path[i] === ':' ? /^[A-Za-z0-9_]+/.exec(path.slice(i + 1)) : null
    if (!m) {
      out += path[i++]
      continue
    }
    i += 1 + m[0].length
    if (path[i] === '{') {
      let depth = 0
      do {
        if (path[i] === '\\') i++
        else if (path[i] === '{') depth++
        else if (path[i] === '}') depth--
        i++
      } while (i < path.length && depth > 0)
    }
    if (path[i] === '?') i++
    out += `{${m[0]}}`
  }
  return out
}

function toolName(file: string): string {
  const base = file.slice(0, file.length - extname(file).length)
  const words = base.split(/[_-]+/).filter((w) => w !== '')
  return words.map((w, i) => (i === 0 ? w.charAt(0).toLowerCase() + w.slice(1) : w.charAt(0).toUpperCase() + w.slice(1))).join('')
}

function sourceExtensions(): string[] {
  const config = JSON.parse(readFileSync(join(ROOT, 'harness.config.json'), 'utf8')) as { source?: { extensions?: unknown } }
  const ext = config.source?.extensions
  if (!Array.isArray(ext) || !ext.every((e) => typeof e === 'string')) throw new Error('harness.config.json の source.extensions が文字列の並びでない')
  return ext as string[]
}

function readNamesTable(): Map<string, string[]> {
  const at = join(ROOT, NAMES_TABLE)
  if (!existsSync(at)) return new Map()
  let raw: unknown
  try {
    raw = JSON.parse(readFileSync(at, 'utf8'))
  } catch (e) {
    throw new Refused(code('INVALID_INPUT'), `名前の表 ${NAMES_TABLE} が JSON として読めない（${(e as Error).message}）`)
  }
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new Refused(code('INVALID_INPUT'), `名前の表 ${NAMES_TABLE} が表の形（ファイル → 操作の名前の並び）でない`)
  }
  const bad = Object.entries(raw as Record<string, unknown>)
    .filter(([file, names]) => file.trim() === '' || !Array.isArray(names) || names.length === 0 || !names.every((n) => typeof n === 'string' && n.trim() !== ''))
    .map(([file]) => file)
  if (bad.length > 0) {
    throw new Refused(code('INVALID_INPUT'), `名前の表 ${NAMES_TABLE} の行が表の形（空でない操作の名前の 1 つ以上の並び）でない: ${bad.join(', ')}`)
  }
  const table = new Map<string, string[]>()
  for (const [file, listed] of Object.entries(raw as Record<string, string[]>)) {
    const key = relative(join(ROOT, TOOLS_DIR), resolve(ROOT, TOOLS_DIR, file)).split(sep).join('/')
    table.set(key, [...(table.get(key) ?? []), ...listed])
  }
  const missing = [...table.keys()].filter((file) => !isFile(join(ROOT, TOOLS_DIR, file)))
  if (missing.length > 0) {
    throw new Refused(code('NOT_FOUND'), `名前の表 ${NAMES_TABLE} に挙げたファイルが無い: ${missing.join(', ')}`)
  }
  return table
}

function isFile(path: string): boolean {
  try {
    return statSync(path).isFile()
  } catch {
    return false
  }
}

function toolEntries(table: Map<string, string[]>, extensions: string[]): Entry[] {
  const names: string[] = []
  const direct = readdirSync(join(ROOT, TOOLS_DIR))
    .filter((f) => extensions.includes(extname(f)) && isFile(join(ROOT, TOOLS_DIR, f)))
    .sort()
  for (const f of direct) {
    if (!table.has(f)) names.push(toolName(f))
  }
  for (const [, listed] of [...table.entries()].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))) names.push(...listed)
  return names.map((name) => ({ kind: 'local-store', name }))
}

async function routeEntries(): Promise<Entry[]> {
  const entries: Entry[] = []
  for (const file of APPS) {
    let app: { routes?: Array<{ method: string; path: string }> }
    const log = console.log
    console.log = (...args: unknown[]) => console.error(...args)
    try {
      app = (await import(pathToFileURL(join(ROOT, file)).href)).default
    } catch (e) {
      throw new Refused(code('INTERNAL'), `app ${file} を読み込めない（${(e as Error).message}）`)
    } finally {
      console.log = log
    }
    if (!app || !Array.isArray(app.routes)) {
      throw new Refused(code('INTERNAL'), `app ${file} の既定の export が登録された経路を持たない`)
    }
    for (const r of app.routes) {
      if (r.method === 'ALL') continue
      entries.push({ kind: 'http', method: r.method, path: toContractPath(r.path) })
    }
  }
  return entries
}

function unique(entries: Entry[]): Entry[] {
  const seen = new Set<string>()
  return entries.filter((e) => {
    const key = e.kind === 'http' ? `http ${e.method} ${e.path}` : `local-store ${e.name}`
    if (seen.has(key)) return false
    seen.add(key)
    return true
  })
}

async function main(): Promise<number> {
  try {
    const table = readNamesTable()
    const tools = toolEntries(table, sourceExtensions())
    const routes = await routeEntries()
    process.stdout.write(unique([...routes, ...tools]).map((e) => JSON.stringify(e) + '\n').join(''))
    return 0
  } catch (e) {
    if (!(e instanceof Refused)) throw e
    console.error(e.reason)
    process.stdout.write(JSON.stringify({ error: { code: e.code, reason: e.reason, ...e.detail } }) + '\n')
    return 1
  }
}

process.exitCode = await main()
