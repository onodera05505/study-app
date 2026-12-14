import { spawnSync } from 'node:child_process'
import { existsSync, readdirSync, readFileSync, realpathSync, statSync } from 'node:fs'
import { dirname, join, relative, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const TESTS_DIR = 'tests'
const HANDLERS_DIR = 'scripts/contract_adapter/handlers'
const KIT_DIR = 'scripts/contract_adapter/kit'
const GOALS_DIR = 'docs/goals'

const TEST_FILE = /\.test\.tsx?$/
const LOCAL_TEST_FILE = /\.local\.test\.tsx?$/
const SOURCE_FILE = /\.(?:ts|tsx|mts)$/
const LOCAL_FIXTURE = /\.local\.ts$/
const HANDLER_FILE = /^(UC-\d{3})(?:\.[^.]+)*\.ts$/
const PROVIDED = ['node_modules/', '.harness/']
const RESOLVE_SUFFIXES = ['', '.ts', '.tsx', '.mts', '.js', '.mjs', '/index.ts', '/index.tsx']

const rel = (abs: string) => relative(ROOT, abs).split(sep).join('/')

function walk(dir: string): string[] {
  const abs = join(ROOT, dir)
  if (!existsSync(abs)) return []
  const out: string[] = []
  for (const name of readdirSync(abs).sort()) {
    if (name === 'node_modules' || name.startsWith('.')) continue
    const child = `${dir}/${name}`
    if (statSync(join(ROOT, child)).isDirectory()) out.push(...walk(child))
    else out.push(child)
  }
  return out
}

type Parsed = { code: string; strings: string[] }

function parse(text: string): Parsed {
  let code = ''
  const strings: string[] = []
  let i = 0
  const n = text.length
  while (i < n) {
    const c = text[i]
    const next = text[i + 1]
    if (c === '/' && next === '/') {
      while (i < n && text[i] !== '\n') i++
      continue
    }
    if (c === '/' && next === '*') {
      const end = text.indexOf('*/', i + 2)
      i = end < 0 ? n : end + 2
      code += ' '
      continue
    }
    if (c === '/' && /[(,=:[!&|?{};+\-*%<>~^]$|^$/.test(code.trimEnd().slice(-1))) {
      let j = i + 1
      let inClass = false
      while (j < n && text[j] !== '\n') {
        const d = text[j]
        if (d === '\\') j++
        else if (d === '[') inClass = true
        else if (d === ']') inClass = false
        else if (d === '/' && !inClass) break
        j++
      }
      code += text.slice(i, j + 1)
      i = j + 1
      continue
    }
    if (c === "'" || c === '"' || c === '`') {
      let value = ''
      let j = i + 1
      let depth = 0
      while (j < n) {
        const d = text[j]
        if (d === '\\') {
          value += text[j + 1] ?? ''
          j += 2
          continue
        }
        if (c === '`' && depth === 0 && d === '$' && text[j + 1] === '{') {
          depth = 1
          value += '\u0000'
          j += 2
          continue
        }
        if (depth > 0) {
          if (d === '{') depth++
          else if (d === '}') depth--
          j++
          continue
        }
        if (d === c || (c !== '`' && d === '\n')) break
        value += d
        j++
      }
      for (const piece of value.split('\u0000')) strings.push(piece)
      code += text.slice(i, j + 1)
      i = j + 1
      continue
    }
    code += c
    i++
  }
  return { code, strings }
}

const parsedCache = new Map<string, Parsed>()
function parsed(file: string): Parsed {
  let p = parsedCache.get(file)
  if (!p) {
    p = parse(readFileSync(join(ROOT, file), 'utf8'))
    parsedCache.set(file, p)
  }
  return p
}

const IMPORTS = [
  /\b(?:import|export)\s[^'"`;]*?\bfrom\s*(['"])([^'"]+)\1/g,
  /\bimport\s*(['"])([^'"]+)\1/g,
  /\bimport\s*\(\s*(['"])([^'"]+)\1\s*\)/g,
  /\brequire\s*\(\s*(['"])([^'"]+)\1\s*\)/g,
]

function importsOf(file: string): string[] {
  const { code } = parsed(file)
  const out = new Set<string>()
  for (const re of IMPORTS) {
    for (const m of code.matchAll(re)) {
      const spec = m[2]
      if (!spec.startsWith('.')) continue
      const base = resolve(join(ROOT, dirname(file)), spec)
      for (const suffix of RESOLVE_SUFFIXES) {
        const abs = base + suffix
        if (existsSync(abs) && statSync(abs).isFile()) {
          if (!relative(ROOT, abs).startsWith('..')) out.add(rel(abs))
          break
        }
      }
    }
  }
  return [...out]
}

function localFixtureReached(file: string, seen = new Set<string>()): string | null {
  seen.add(file)
  for (const dep of importsOf(file)) {
    if (LOCAL_FIXTURE.test(dep) && dep.startsWith(`${TESTS_DIR}/`)) return dep
    if (seen.has(dep) || !SOURCE_FILE.test(dep)) continue
    const via = localFixtureReached(dep, seen)
    if (via) return via
  }
  return null
}

function reaches(file: string, target: string, seen = new Set<string>()): boolean {
  seen.add(file)
  for (const dep of importsOf(file)) {
    if (dep === target) return true
    if (!seen.has(dep) && SOURCE_FILE.test(dep) && reaches(dep, target, seen)) return true
  }
  return false
}

class Unverifiable extends Error {}

const gitReason = (r: ReturnType<typeof spawnSync>) =>
  String(r.stderr ?? '')
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean)
    .pop() ?? (r.error ? r.error.message : `終了の状態 ${r.status}`)

function indexedPaths(): Set<string> {
  const top = spawnSync('git', ['rev-parse', '--show-toplevel'], { cwd: ROOT, encoding: 'utf8' })
  if (top.status !== 0) throw new Unverifiable(`git が ${ROOT} を作業ツリーと読まない（${gitReason(top)}）`)
  const topDir = top.stdout.trim()
  if (realpathSync(topDir) !== realpathSync(ROOT)) throw new Unverifiable(`${ROOT} は git の作業ツリーの根でない（根は ${topDir}）`)
  const r = spawnSync('git', ['ls-files', '-z'], { cwd: ROOT, encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 })
  if (r.status !== 0) throw new Unverifiable(`git が索引の読み出しを断る（${gitReason(r)}）`)
  return new Set(r.stdout.split('\0').filter(Boolean))
}

const entriesCache = new Map<string, Set<string>>()
function entriesOf(dir: string): Set<string> {
  let names = entriesCache.get(dir)
  if (!names) {
    let listed: string[] = []
    try {
      listed = readdirSync(join(ROOT, dir))
    } catch {
      listed = []
    }
    names = new Set(listed)
    entriesCache.set(dir, names)
  }
  return names
}

function existsExactly(p: string): boolean {
  const parts = p.split('/')
  for (let i = 0; i < parts.length; i++) {
    if (!entriesOf(parts.slice(0, i).join('/')).has(parts[i])) return false
  }
  return true
}

function untracked(p: string, indexed: Set<string>, indexedDirs: Set<string>): boolean {
  if (p === '.git' || p.startsWith('.git/')) return false
  if (!existsExactly(p)) return false
  const parts = p.split('/')
  for (let i = 1; i <= parts.length; i++) if (indexed.has(parts.slice(0, i).join('/'))) return false
  return !indexedDirs.has(p)
}

function dirsOf(indexed: Set<string>): Set<string> {
  const out = new Set<string>()
  for (const f of indexed) {
    const parts = f.split('/')
    for (let i = 1; i < parts.length; i++) out.add(parts.slice(0, i).join('/'))
  }
  return out
}

function joinedLiterals(code: string): string[] {
  const out: string[] = []
  for (const m of code.matchAll(/\b(?:join|resolve)\s*\(/g)) {
    const args: string[] = []
    let depth = 0
    let cur = ''
    let quote = ''
    let i = (m.index ?? 0) + m[0].length
    for (; i < code.length; i++) {
      const c = code[i]
      if (quote) {
        cur += c
        if (c === '\\') cur += code[++i] ?? ''
        else if (c === quote) quote = ''
        continue
      }
      if (c === "'" || c === '"' || c === '`') quote = c
      else if (c === '(' || c === '[' || c === '{') depth++
      else if (c === ')' || c === ']' || c === '}') {
        if (depth === 0) break
        depth--
      } else if (c === ',' && depth === 0) {
        args.push(cur.trim())
        cur = ''
        continue
      }
      cur += c
    }
    args.push(cur.trim())
    let run: string[] = []
    const flush = () => {
      if (run.length > 1) out.push(run.join('/'))
      run = []
    }
    for (const a of args) {
      const lit = /^(['"])([^'"\\]*)\1$/.exec(a) ?? /^`([^`$\\]*)`$/.exec(a)
      if (lit) run.push(lit[2] ?? lit[1])
      else flush()
    }
    flush()
  }
  return out
}

function pathLiterals(file: string): string[] {
  const out = new Set<string>()
  const { code, strings } = parsed(file)
  for (const s of [...strings, ...joinedLiterals(code)]) {
    const v = s.trim()
    if (!v || /\s/.test(v) || v === '.' || v === '..') continue
    if (v.startsWith('/') || /^[a-z][a-z0-9+.-]*:/i.test(v)) continue
    const abs = v.startsWith('./') || v.startsWith('../') ? resolve(join(ROOT, dirname(file)), v) : resolve(ROOT, v)
    const r = relative(ROOT, abs)
    if (!r || r.startsWith('..')) continue
    const p = r.split(sep).join('/')
    if (PROVIDED.some((d) => p === d.slice(0, -1) || p.startsWith(d))) continue
    out.add(p)
  }
  return [...out]
}

function runsAllCases(code: string): boolean {
  const starts = [...code.matchAll(/(['"`])contract-run\1|(['"`])run cases\2|(['"`])run\3\s*,\s*(['"`])cases\4/g)]
  return starts.some((m) => {
    const from = m.index ?? 0
    const end = code.indexOf(']', from)
    const segment = code.slice(from, end < 0 ? undefined : end)
    return !/(['"`])--uc\1/.test(segment)
  })
}

function startsWrangler(code: string, strings: string[]): boolean {
  if (/\b(?:spawn|spawnSync|exec|execSync|execFile|execFileSync)\s*\(\s*(['"`])wrangler\1/.test(code)) return true
  if (/(['"`])npx\1\s*,\s*\[\s*(?:(['"`])-[^'"`]*\2\s*,\s*)*(['"`])wrangler\3/.test(code)) return true
  return strings.some((s) => /^(?:npx\s+(?:-\S+\s+)*)?wrangler\s+[a-z]/.test(s.trim()))
}

function localUses(file: string, isUntracked: (p: string) => boolean): string[] {
  const { code, strings } = parsed(file)
  const uses: string[] = []
  if (strings.some((s) => s.includes('sandbox-exec'))) uses.push('囲いの道具 sandbox-exec を起こす')
  if (startsWrangler(code, strings)) uses.push('配備の道具 wrangler を起こす')
  if (strings.some((s) => /(?:^|\/)\.wrangler(?:\/|$)/.test(s.trim()))) uses.push('手元の保存先 .wrangler を名指す')
  if (/\bhomedir\s*\(|\bprocess\.env\.HOME\b|\bprocess\.env\[\s*['"]HOME['"]\s*\]/.test(code) || strings.some((s) => s.startsWith('~/')))
    uses.push('家の置き場を名指す')
  const named = pathLiterals(file).filter(isUntracked)
  if (named.length) uses.push(`リポジトリが追跡しないパス ${named.join('・')} を名指す`)
  if (runsAllCases(code)) uses.push('契約の実例の確かめを UC を絞らずに起こす')
  return uses
}

function contractUcs(): string[] {
  const out = new Set<string>()
  for (const file of walk(GOALS_DIR)) {
    if (!file.endsWith('/contract.yaml')) continue
    const m = /^x-uc:\s*['"]?(UC-\d{3})\b/m.exec(readFileSync(join(ROOT, file), 'utf8'))
    const folder = /\/(UC-\d{3})[^/]*\/contract\.yaml$/.exec(file)
    const uc = m?.[1] ?? folder?.[1]
    if (uc) out.add(uc)
  }
  return [...out]
}

function main(): number {
  const files = walk(TESTS_DIR)
  const tests = files.filter((f) => TEST_FILE.test(f))
  const fixtures = files.filter((f) => SOURCE_FILE.test(f) && !TEST_FILE.test(f))

  let indexed: Set<string>
  try {
    indexed = indexedPaths()
  } catch (e) {
    if (!(e instanceof Unverifiable)) throw e
    console.log(`✘ リポジトリが追跡するパスを確かめられない: ${e.message}`)
    console.log('追跡を確かめられないので、振り分けを示さず、どのテストも回さない')
    return 1
  }
  const indexedDirs = dirsOf(indexed)
  const isUntracked = (p: string) => untracked(p, indexed, indexedDirs)

  const mismatches: string[] = []
  const portableTests: string[] = []
  const localTests: string[] = []
  for (const t of tests) {
    const via = localFixtureReached(t)
    const named = LOCAL_TEST_FILE.test(t)
    if (via && !named) mismatches.push(`手元の物の土台を読み込むのに手元だけの名前を持たないテストのファイル: ${t}（読み込む手元の物の土台: ${via}）`)
    else if (!via && named) mismatches.push(`手元だけの名前を持つのに手元の物の土台を読み込まないテストのファイル: ${t}`)
    const untrackedNamed = pathLiterals(t).filter(isUntracked)
    if (untrackedNamed.length)
      mismatches.push(`土台を通さずにリポジトリが追跡しないファイルを名指すテストのファイル: ${t}（名指すパス: ${untrackedNamed.join('・')}）`)
    ;(via ? localTests : portableTests).push(t)
  }
  const handlerFiles = new Map<string, string[]>()
  for (const f of walk(HANDLERS_DIR)) {
    const m = HANDLER_FILE.exec(f.slice(HANDLERS_DIR.length + 1))
    if (!m) continue
    handlerFiles.set(m[1], [...(handlerFiles.get(m[1]) ?? []), f])
  }
  const handlers = [...handlerFiles.values()].flat()

  for (const f of fixtures) {
    if (LOCAL_FIXTURE.test(f)) continue
    const uses = localUses(f, isUntracked)
    if (!uses.length) continue
    const users = [...fixtures, ...tests, ...handlers].filter((u) => u !== f && reaches(u, f))
    mismatches.push(
      [`手元の物を使うのに手元の物の土台の名前を持たない土台: ${f}（${uses.join('。')}）`, ...users.map((u) => `    この土台を読み込む物: ${u}`)].join('\n'),
    )
  }
  const adapterFiles = [...walk(HANDLERS_DIR), ...walk(KIT_DIR)].filter((f) => SOURCE_FILE.test(f))
  for (const f of adapterFiles) {
    const uses = localUses(f, isUntracked)
    if (uses.length) mismatches.push(`手元の物の土台を通さずに手元の物を使う契約の受け渡し役のファイル: ${f}（${uses.join('。')}）`)
  }
  const ucs = [...new Set([...contractUcs(), ...handlerFiles.keys()])].sort()
  const localUcs = ucs.filter((uc) => (handlerFiles.get(uc) ?? []).some((f) => localFixtureReached(f)))
  const portableUcs = ucs.filter((uc) => !localUcs.includes(uc))

  if (mismatches.length) {
    for (const m of mismatches) console.log(`✘ ${m}`)
    console.log(`名前と中身の食い違い ${mismatches.length} 件。名前を直すまで、どのテストも回さない`)
    return 1
  }
  const section = (title: string, names: string[]) => {
    console.log(`${title}（${names.length} 件）:`)
    for (const name of names) console.log(`  ${name}`)
  }
  section('手元に依らないテストのファイル（単体テストの組 portable が回す）', portableTests)
  section('手元だけのテストのファイル（単体テストの組 local が回し、手元の入口 npm test が受け持つ）', localTests)
  section('手元に依らない UC（契約の実例を共有の置き場でも回す）', portableUcs)
  section('手元だけの UC（契約の実例は手元の入口 npm test が受け持つ）', localUcs)
  return 0
}

process.exitCode = main()
