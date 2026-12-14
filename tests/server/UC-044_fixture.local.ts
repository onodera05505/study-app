import { spawnSync } from 'node:child_process'
import { constants, copyFileSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, readlinkSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

export const ROOT = join(fileURLToPath(new URL('.', import.meta.url)), '..', '..')

const NOT_COPIED = ['tests/', 'scripts/contract_adapter/handlers/', 'data/', 'public/', '.claude/', 'brain/', 'apm_modules/', 'full']

export const ucId = (n: number) => ['UC', String(n)].join('-')
export const PORTABLE_UC = ucId(992)
export const LOCAL_UC = ucId(991)

export const PORTABLE_TEST = 'tests/server/probe_portable.test.ts'
export const LOCAL_FIXTURE = 'tests/server/probe_fixture.local.ts'
export const LOCAL_TEST = 'tests/server/probe_local.local.test.ts'
export const MID_FIXTURE = 'tests/server/probe_mid_fixture.ts'
export const INDIRECT_TEST = 'tests/server/probe_indirect.local.test.ts'

export const STORAGE_USE = "return existsSync(join(root, '.wrangler', 'state', 'v3', 'd1'))"
export const IGNORED_SETTINGS = '.claude/settings.local.json'
export const RECORD_GATE = 'coverage'

const PROBE_BIN = '.harness/bin'

const temps: string[] = []

export async function removeTemps(): Promise<void> {
  await Promise.all(temps.splice(0).map((dir) => rm(dir, { recursive: true, force: true })))
}

function git(root: string, args: string[]): string {
  const r = spawnSync('git', args, {
    cwd: root,
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
    env: { ...process.env, GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1' },
  })
  if (r.status !== 0) throw new Error(`git ${args.join(' ')} が通らない: ${r.stderr}`)
  return r.stdout
}

const markLine = (name: string) =>
  `mkdirSync(new URL('../../.probe/', import.meta.url), { recursive: true }); writeFileSync(new URL('../../.probe/${name}', import.meta.url), '1')`

export const probeTest = (mark: string, opts: { imports?: string[]; fails?: boolean } = {}) =>
  [
    "import { mkdirSync, writeFileSync } from 'node:fs'",
    "import { expect, it } from 'vitest'",
    ...(opts.imports ?? []),
    '',
    `it('仕込みのテスト（${mark}）', () => {`,
    `  ${markLine(mark)}`,
    `  expect(${opts.fails ? 'false' : 'true'}).toBe(true)`,
    '})',
    '',
  ].join('\n')

const handler = (uc: string, imports: string[] = []) =>
  [...imports, "import { defineHandler } from '../kit/protocol'", '', `export default defineHandler({ uc: '${uc}', operations: {} })`, ''].join('\n')

const RECORD_JS = (tool: string) => `import { appendFileSync, mkdirSync } from 'node:fs'
const dir = new URL('../../.probe/', import.meta.url)
mkdirSync(dir, { recursive: true })
const tool = ${tool}
appendFileSync(new URL('calls.jsonl', dir), JSON.stringify({ tool, argv: process.argv.slice(${tool === 'process.argv[2]' ? 3 : 2}) }) + '\\n')
`
const RECORD_PY = (tool: string) => `#!/usr/bin/env python3
import json, os, sys
d = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..", ".probe")
os.makedirs(d, exist_ok=True)
with open(os.path.join(d, "calls.jsonl"), "a", encoding="utf-8") as f:
    f.write(json.dumps({"tool": ${JSON.stringify(tool)}, "argv": sys.argv[1:]}) + "\\n")
`
const RECORD_TS = (tool: string) => `import { appendFileSync, mkdirSync } from 'node:fs'
const dir = new URL('../../.probe/', import.meta.url)
mkdirSync(dir, { recursive: true })
appendFileSync(new URL('calls.jsonl', dir), JSON.stringify({ tool: ${JSON.stringify(tool)}, argv: process.argv.slice(2) }) + '\\n')
`

export type Shadow44 = {
  root: string
  localTest: string
  localUc: string
  portableTest: string
  portableUc: string
  path: (rel: string) => string
  add: (rel: string, content: string) => void
  unverifiable: (kind: 'no-git' | 'refused') => void
}

export type ShadowOptions = {
  portableFails?: boolean
  indirect?: boolean
  files?: Record<string, string>
  untracked?: Record<string, string>
}

export function makeShadow(opts: ShadowOptions = {}): Shadow44 {
  const base = mkdtempSync(join(tmpdir(), 'uc044-'))
  temps.push(base)
  const root = join(base, 'root')
  mkdirSync(root)
  const listed = git(ROOT, ['ls-files', '-z', '--cached', '--others', '--exclude-standard'])
    .split('\0')
    .filter((rel) => rel && !NOT_COPIED.some((p) => rel === p || rel.startsWith(p)))
  for (const rel of new Set(listed)) {
    const from = join(ROOT, rel)
    if (!existsSync(from) && !lstatSync(from, { throwIfNoEntry: false })) continue
    const to = join(root, rel)
    mkdirSync(dirname(to), { recursive: true })
    const st = lstatSync(from)
    if (st.isSymbolicLink()) symlinkSync(readlinkSync(from), to)
    else if (st.isFile()) copyFileSync(from, to, constants.COPYFILE_FICLONE)
  }
  symlinkSync(join(ROOT, 'node_modules'), join(root, 'node_modules'))

  const path = (rel: string) => join(root, rel)
  const put = (rel: string, content: string) => {
    mkdirSync(dirname(path(rel)), { recursive: true })
    writeFileSync(path(rel), content)
  }
  put('.harness/bin/harness.mjs', RECORD_JS("'harness'"))
  put('.harness/bin/record.mjs', RECORD_JS('process.argv[2]'))
  put(`${PROBE_BIN}/check_source.py`, RECORD_PY('check_source'))
  put(`${PROBE_BIN}/check_docs.py`, RECORD_PY('check_docs'))
  put(`${PROBE_BIN}/list_entries.ts`, RECORD_TS('list_entries'))
  const config = JSON.parse(readFileSync(path('harness.config.json'), 'utf8')) as { commands: Record<string, unknown> }
  config.commands.lint = `python3 ${PROBE_BIN}/check_source.py && python3 ${PROBE_BIN}/check_docs.py`
  config.commands.list_entries = `npx tsx ${PROBE_BIN}/list_entries.ts`
  put('harness.config.json', `${JSON.stringify(config, null, 2)}\n`)
  const pkg = JSON.parse(readFileSync(path('package.json'), 'utf8')) as { scripts: Record<string, string> }
  pkg.scripts.typecheck = 'node .harness/bin/record.mjs typecheck'
  put('package.json', `${JSON.stringify(pkg, null, 2)}\n`)
  put(PORTABLE_TEST, probeTest('portable', { fails: opts.portableFails }))
  put(LOCAL_FIXTURE, `import { mkdirSync, writeFileSync } from 'node:fs'\n\n${markLine('local-fixture')}\n\nexport const PROBE = 'local'\n`)
  put(LOCAL_TEST, probeTest('local', { imports: ["import { PROBE } from './probe_fixture.local'", 'void PROBE'] }))
  put(`scripts/contract_adapter/handlers/${PORTABLE_UC}.ts`, handler(PORTABLE_UC))
  put(`scripts/contract_adapter/handlers/${LOCAL_UC}.ts`, handler(LOCAL_UC, ["import { PROBE } from '../../../tests/server/probe_fixture.local'", 'void PROBE']))
  if (opts.indirect) {
    put(MID_FIXTURE, "export { PROBE } from './probe_fixture.local'\n")
    put(INDIRECT_TEST, probeTest('indirect', { imports: ["import { PROBE } from './probe_mid_fixture'", 'void PROBE'] }))
  }
  for (const [rel, content] of Object.entries(opts.files ?? {})) put(rel, content)

  git(root, ['init', '-q'])
  writeFileSync(join(root, '.git', 'info', 'exclude'), '/node_modules\n/.harness/\n/.probe/\n')
  git(root, ['add', '-A'])
  for (const [rel, content] of Object.entries(opts.untracked ?? {})) put(rel, content)
  return {
    root,
    localTest: LOCAL_TEST,
    localUc: LOCAL_UC,
    portableTest: PORTABLE_TEST,
    portableUc: PORTABLE_UC,
    path,
    add: (rel, content) => {
      put(rel, content)
      git(root, ['add', '-f', '--', rel])
    },
    unverifiable: (kind) => {
      rmSync(path('.git'), { recursive: true, force: true })
      if (kind === 'refused') writeFileSync(path('.git'), `gitdir: ${join(base, 'no-such-git-dir')}\n`)
    },
  }
}

export type Run = { status: number | null; stdout: string; stderr: string; out: string }

export function entryOf(root: string, name: string): string[] {
  for (const [ext, command] of [
    ['.sh', ['bash']],
    ['.ts', ['npx', 'tsx']],
    ['.py', ['python3']],
  ] as const) {
    const file = join(root, 'scripts', `${name}${ext}`)
    if (existsSync(file)) return [...command, file]
  }
  throw new Error(`入口 scripts/${name}.(sh|ts|py) が無い`)
}

export function childEnv(): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = {}
  for (const [k, v] of Object.entries(process.env)) if (!/^VITEST/.test(k) && k !== 'TEST' && k !== 'NODE_ENV') env[k] = v
  return env
}

export function runTool(s: Shadow44, name: string): Run {
  const [command, ...args] = entryOf(s.root, name)
  const env = childEnv()
  const r = spawnSync(command, args, { cwd: s.root, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, timeout: 300_000, env })
  const stdout = r.stdout ?? ''
  const stderr = r.stderr ?? ''
  return { status: r.status, stdout, stderr, out: `${stdout}\n${stderr}`.split(s.root).join('<root>') }
}

export const runPortableChecks = (s: Shadow44) => runTool(s, 'run_portable_checks')
export const classifyChecks = (s: Shadow44) => runTool(s, 'classify_checks')

export const outOf = (r: Run) => `終了 ${r.status}\n${r.out.slice(-3000)}`

export type Call = { tool: string; argv: string[] }
export function calls(s: Shadow44): Call[] {
  const file = s.path('.probe/calls.jsonl')
  if (!existsSync(file)) return []
  return readFileSync(file, 'utf8')
    .split('\n')
    .filter((l) => l.trim())
    .map((l) => JSON.parse(l) as Call)
}
export const runCasesCalls = (s: Shadow44) => calls(s).filter((c) => c.tool === 'harness' && c.argv.includes('run') && c.argv.includes('cases'))

export const ran = (s: Shadow44, mark: string) => existsSync(s.path(`.probe/${mark}`))

export function groupsOf(out: string, name: string): Set<'local' | 'portable'> {
  const label = (line: string): 'local' | 'portable' | null => {
    const l = line.lastIndexOf('手元だけ')
    const p = line.lastIndexOf('手元に依らない')
    if (l < 0 && p < 0) return null
    return l > p ? 'local' : 'portable'
  }
  const groups = new Set<'local' | 'portable'>()
  let current: 'local' | 'portable' | null = null
  for (const line of out.split('\n')) {
    const own = label(line.split(name).join(''))
    if (line.includes(name)) {
      const g = own ?? current
      if (g) groups.add(g)
    }
    if (own) current = own
  }
  return groups
}
