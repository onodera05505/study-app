import { spawnSync } from 'node:child_process'
import { mkdir, readdir, readFile, rm, symlink, writeFile } from 'node:fs/promises'
import { existsSync, readdirSync, readFileSync, realpathSync } from 'node:fs'
import { dirname } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { join } from 'node:path'
import { Unanswerable, type Answer, type ExampleLine } from './protocol'
import { REPO_ROOT, fakeCommands, runTool, shadowRoot, toolErrorCode, unnamedStop, type Shadow, type ToolRun } from './tool'

const ALWAYS_COPIED = ['scripts', 'src', 'portal']
const REBUILT = new Set(['data', 'tests'])
const PROVIDED_LINKED = ['.harness']

function git(cwd: string, args: string[], input?: string): string {
  const r = spawnSync('git', args, {
    cwd,
    input,
    encoding: 'utf8',
    maxBuffer: 256 * 1024 * 1024,
    env: { ...process.env, GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1' },
  })
  if (r.status !== 0) throw new Unanswerable(`影の根を組むための git ${args[0]} が通らない: ${(r.stderr ?? '').trim().slice(0, 200)}`)
  return r.stdout
}

let trackedCache: string[] | null = null
function trackedPaths(): string[] {
  trackedCache ??= git(REPO_ROOT, ['ls-files', '-z']).split('\0').filter(Boolean)
  return trackedCache
}

const trackedUnder = (rel: string) => trackedPaths().filter((p) => p === rel || p.startsWith(`${rel}/`))

const trackedTop = () => [...new Set(trackedPaths().map((p) => p.split('/')[0]))]

let untrackedCache: string[] | null = null
function untrackedPaths(): string[] {
  untrackedCache ??= git(REPO_ROOT, ['ls-files', '-o', '-z', '--directory']).split('\0').filter(Boolean)
  return untrackedCache
}

const childrenOf = (paths: string[], rel: string) => [...new Set(paths.filter((p) => p.startsWith(`${rel}/`)).map((p) => p.slice(rel.length + 1).split('/')[0]).filter(Boolean))]

const CLONE_PAIRS = String.raw`
import ctypes, json, os, shutil, sys
pairs = json.load(sys.stdin)
try:
    clonefile = ctypes.CDLL(None, use_errno=True).clonefile
except AttributeError:
    clonefile = None
for src, dst in pairs:
    os.makedirs(os.path.dirname(dst), exist_ok=True)
    if clonefile is not None and clonefile(src.encode(), dst.encode(), 1) == 0:
        continue
    if os.path.islink(src):
        os.symlink(os.readlink(src), dst)
    elif os.path.isdir(src):
        shutil.copytree(src, dst, symlinks=True)
    else:
        shutil.copy2(src, dst)
`

async function clonePairs(pairs: Array<[string, string]>): Promise<void> {
  if (pairs.length === 0) return
  const r = spawnSync('python3', ['-c', CLONE_PAIRS], { input: JSON.stringify(pairs), encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 })
  if (r.status !== 0) throw new Unanswerable(`前提の写しを作れない: ${(r.stderr ?? '').trim().slice(0, 200)}`)
}

function trackedPairs(root: string, from: string, to: string = from): Array<[string, string]> {
  const files = trackedUnder(from)
  if (files.length === 0) throw new Unanswerable(`前提の写しの元をリポジトリが追跡していない: ${from}`)
  if (files.length === 1 && files[0] === from) return [[join(REPO_ROOT, from), join(root, to)]]
  const mixed = new Set(childrenOf(untrackedPaths(), from))
  return childrenOf(files, from).flatMap((c): Array<[string, string]> =>
    mixed.has(c) ? trackedPairs(root, `${from}/${c}`, `${to}/${c}`) : [[join(REPO_ROOT, from, c), join(root, to, c)]],
  )
}

const copyTracked = (root: string, from: string, to: string = from) => clonePairs(trackedPairs(root, from, to))

function trackLikeRepository(root: string): void {
  git(root, ['init', '-q'])
  git(root, ['update-index', '-z', '--index-info'], git(REPO_ROOT, ['ls-files', '-s', '-z']))
}

export type ProjectShadow = Shadow & {
  env: NodeJS.ProcessEnv
  localDb: string
  remoteDb: string
  run: (command: string[], timeoutMs?: number) => Promise<ToolRun>
  learning: (from: string, to?: string) => Promise<void>
  readJson: (rel: string) => Promise<any>
  writeJson: (rel: string, value: unknown) => Promise<void>
}

export async function projectShadow(options: { learnings?: string[]; copy?: string[]; git?: boolean } = {}): Promise<ProjectShadow> {
  const shadow = await shadowRoot()
  const root = shadow.root
  try {
    const top = trackedTop()
    const own = new Set(options.learnings ?? [])
    const pairs: Array<[string, string]> = []
    for (const name of top) {
      if (REBUILT.has(name)) continue
      if (ALWAYS_COPIED.includes(name)) pairs.push(...trackedPairs(root, name))
      else await symlink(join(REPO_ROOT, name), join(root, name))
    }
    for (const rel of options.copy ?? []) pairs.push(...trackedPairs(root, rel))
    for (const key of own) {
      if (trackedUnder(`data/${key}`).length === 0) throw new Unanswerable(`前提の学びの置き場がリポジトリに無い: data/${key}`)
      pairs.push(...trackedPairs(root, `data/${key}`))
    }
    await clonePairs(pairs)
    for (const name of PROVIDED_LINKED) if (existsSync(join(REPO_ROOT, name))) await symlink(join(REPO_ROOT, name), join(root, name))
    await mkdir(join(root, 'tests'), { recursive: true })
    await mkdir(join(root, 'data'), { recursive: true })
    const learningsInRepo = [...new Set(trackedUnder('data').map((p) => p.split('/')[1]).filter(Boolean))]
    for (const name of learningsInRepo) {
      if (!own.has(name)) await symlink(join(REPO_ROOT, 'data', name), join(root, 'data', name))
    }
    await layNodeModules(root)
    const tmp = shadow.path('.tmp')
    await mkdir(tmp)
    const localDb = shadow.path('.storage/local.sqlite')
    const remoteDb = shadow.path('.storage/remote.sqlite')
    await mkdir(shadow.path('.storage'))
    makeStorage(localDb)
    makeStorage(remoteDb)
    const fake = shadow.path('.storage/wrangler.py')
    await writeFile(fake, FAKE_WRANGLER)
    const base = await fakeCommands(shadow, {
      wrangler: `exec python3 "${fake}" "$@"`,
      npx: npxBody(fake),
      curl: `echo "契約の実例の確かめでは外へ出ない（curl $*）" >&2\nexit 7`,
    })
    const repoBin = join(REPO_ROOT, 'node_modules', '.bin')
    const env: NodeJS.ProcessEnv = {
      ...base,
      PATH: (base.PATH ?? '')
        .split(':')
        .filter((entry) => entry !== repoBin)
        .join(':'),
      TD_DB_LOCAL: localDb,
      TD_DB_REMOTE: remoteDb,
      TD_SANDBOX: root,
      TD_MIGRATIONS: join(REPO_ROOT, 'migrations'),
      TD_WRANGLER_VERSION: PINNED_WRANGLER,
      TD_ACCOUNT: ACCOUNT,
      CLOUDFLARE_API_TOKEN: 'contract-adapter-invalid-token',
      CLOUDFLARE_ACCOUNT_ID: ACCOUNT,
      WRANGLER_SEND_METRICS: 'false',
      XDG_CONFIG_HOME: shadow.path('.xdg'),
      TMPDIR: tmp,
    }
    if (options.git) trackLikeRepository(root)
    const project: ProjectShadow = {
      ...shadow,
      env,
      localDb,
      remoteDb,
      run: (command, timeoutMs) => runTool(command, { cwd: root, env, timeoutMs }),
      learning: (from, to = from) => cloneLearning(root, from, to),
      readJson: async (rel) => JSON.parse(await readFile(shadow.path(rel), 'utf8')),
      writeJson: async (rel, value) => shadow.write(rel, `${JSON.stringify(value, null, 2)}\n`),
    }
    return project
  } catch (error) {
    await shadow.cleanup()
    throw error
  }
}

async function cloneLearning(root: string, from: string, to: string): Promise<void> {
  if (trackedUnder(`data/${from}`).length === 0) throw new Unanswerable(`前提の学びの置き場がリポジトリに無い: data/${from}`)
  const target = join(root, 'data', to)
  await rm(target, { recursive: true, force: true })
  await mkdir(target, { recursive: true })
  await copyTracked(root, `data/${from}`, `data/${to}`)
}

async function layNodeModules(root: string): Promise<void> {
  const real = join(REPO_ROOT, 'node_modules')
  if (!existsSync(real)) return
  const modules = join(root, 'node_modules')
  const bin = join(modules, '.bin')
  await mkdir(bin, { recursive: true })
  for (const name of await readdir(real)) {
    if (['.bin', 'wrangler', '.vite', '.cache'].includes(name)) continue
    await symlink(join(real, name), join(modules, name))
  }
  if (existsSync(join(real, '.bin'))) {
    for (const name of await readdir(join(real, '.bin'))) {
      if (name === 'wrangler' || name === 'wrangler2') continue
      await symlink(realpathSync(join(real, '.bin', name)), join(bin, name))
    }
  }
  const pkg = join(modules, 'wrangler')
  await mkdir(join(pkg, 'bin'), { recursive: true })
  await writeFile(join(pkg, 'package.json'), JSON.stringify({ name: 'wrangler', version: PINNED_WRANGLER, bin: { wrangler: 'bin/wrangler' } }))
  await writeFile(join(pkg, 'bin', 'wrangler'), `#!/bin/sh\nexec python3 "$TD_SANDBOX/.storage/wrangler.py" "$@"\n`, { mode: 0o755 })
  await writeFile(join(pkg, 'bin', 'wrangler.js'), `#!/bin/sh\nexec python3 "$TD_SANDBOX/.storage/wrangler.py" "$@"\n`, { mode: 0o755 })
  await symlink(join(pkg, 'bin', 'wrangler'), join(bin, 'wrangler'))
  await symlink(join(pkg, 'bin', 'wrangler'), join(bin, 'wrangler2'))
}

const npxBody = (fake: string) => `orig="$*"
while [ $# -gt 0 ]; do
  case "$1" in
    -y|--yes|-q|--quiet|--no|--no-install) shift ;;
    -p|--package) shift 2 ;;
    --) shift; break ;;
    -*) shift ;;
    *) break ;;
  esac
done
name="$1"; [ $# -gt 0 ] && shift
base="\${name%@*}"; [ -n "$base" ] || base="$name"
d="$PWD"
while :; do
  if [ -x "$d/node_modules/.bin/$base" ]; then exec "$d/node_modules/.bin/$base" "$@"; fi
  [ "$d" = / ] && break
  d="$(dirname "$d")"
done
case "$base" in
  wrangler*) exec python3 "${fake}" "$@" ;;
esac
for p in $(echo "$PATH" | tr ':' ' '); do
  if [ -x "$p/npx" ] && [ "$p" != "$(dirname "$0")" ]; then exec "$p/npx" --no "$base" "$@"; fi
done
echo "npx が見つからない: $orig" >&2
exit 127`

const PINNED_WRANGLER: string = (() => {
  try {
    const lock = JSON.parse(readFileSync(join(REPO_ROOT, 'package-lock.json'), 'utf8')) as { packages?: Record<string, { version?: string }> }
    return lock.packages?.['node_modules/wrangler']?.version ?? '0.0.0'
  } catch {
    return '0.0.0'
  }
})()

const ACCOUNT: string = (() => {
  try {
    return (JSON.parse(readFileSync(join(REPO_ROOT, 'scripts', 'pages_projects.json'), 'utf8')) as { account_id?: string }).account_id ?? ''
  } catch {
    return ''
  }
})()

function makeStorage(file: string): void {
  const db = new DatabaseSync(file, { enableForeignKeyConstraints: false })
  try {
    db.exec('CREATE TABLE d1_migrations (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT UNIQUE, applied_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP NOT NULL)')
    const dir = join(REPO_ROOT, 'migrations')
    const names = existsSync(dir) ? readdirSyncSorted(dir) : []
    for (const name of names) {
      for (const statement of readFileSync(join(dir, name), 'utf8').split(/-->\s*statement-breakpoint/)) if (statement.trim()) db.exec(statement)
      db.prepare('INSERT INTO d1_migrations (name) VALUES (?)').run(name)
    }
  } finally {
    db.close()
  }
}

function readdirSyncSorted(dir: string): string[] {
  return readdirSync(dir)
    .filter((name) => name.endsWith('.sql'))
    .sort()
}

export function flowInto(dbFile: string, sql: string): void {
  const db = new DatabaseSync(dbFile, { enableForeignKeyConstraints: true })
  try {
    db.exec(sql)
  } finally {
    db.close()
  }
}

const FAKE_WRANGLER = `import json, os, sqlite3, sys
args = sys.argv[1:]
side = 'remote' if '--remote' in args else 'local'
db_path = os.environ['TD_DB_REMOTE' if side == 'remote' else 'TD_DB_LOCAL']

def _value_of(*names):
    for i, a in enumerate(args):
        for n in names:
            if a == n and i + 1 < len(args):
                return args[i + 1]
            if a.startswith(n + '='):
                return a[len(n) + 1:]
    return None

def _table(rows):
    if not rows:
        return
    cols = list(rows[0].keys())
    cells = [[('null' if r[c] is None else str(r[c])) for c in cols] for r in rows]
    w = [max([len(c)] + [len(r[i]) for r in cells]) for i, c in enumerate(cols)]
    line = lambda l, m, r: l + m.join('─' * (n + 2) for n in w) + r
    print(line('┌', '┬', '┐'))
    print('│ ' + ' │ '.join(c.ljust(w[i]) for i, c in enumerate(cols)) + ' │')
    print(line('├', '┼', '┤'))
    for r in cells:
        print('│ ' + ' │ '.join(v.ljust(w[i]) for i, v in enumerate(r)) + ' │')
    print(line('└', '┴', '┘'))

def _statements(sql):
    out, buf = [], ''
    for part in sql.replace(';', ';\\n').split('\\n'):
        buf += part + '\\n'
        if sqlite3.complete_statement(buf):
            out.append(buf)
            buf = ''
    if buf.strip():
        out.append(buf)
    return out

if args[:1] in (['--version'], ['-v'], ['version']):
    print(os.environ.get('TD_WRANGLER_VERSION', '0.0.0'))
    sys.exit(0)
if args[:1] == ['whoami']:
    print(' ⛅️ wrangler ' + os.environ.get('TD_WRANGLER_VERSION', '0.0.0'))
    print('👋 You are logged in with an API Token.')
    print('┌──────────────┬──────────────────────────────────┐')
    print('│ Account Name │ Account ID                       │')
    print('│ Personal     │ ' + os.environ.get('TD_ACCOUNT', '') + ' │')
    print('└──────────────┴──────────────────────────────────┘')
    sys.exit(0)
if args[:3] == ['d1', 'migrations', 'list']:
    files = sorted(n for n in os.listdir(os.environ['TD_MIGRATIONS']) if n.endswith('.sql'))
    db = sqlite3.connect(db_path)
    try:
        applied = [r[0] for r in db.execute('SELECT name FROM d1_migrations')]
    except sqlite3.Error:
        applied = []
    pending = [f for f in files if f not in applied]
    print(' ⛅️ wrangler ' + os.environ.get('TD_WRANGLER_VERSION', '0.0.0'))
    if not pending:
        print('✅ No migrations to apply!')
    else:
        print('Migrations to be applied:')
        _table([{'Name': n} for n in pending])
    sys.exit(0)
if args[:2] == ['d1', 'migrations']:
    sys.exit(0)
if args[:2] == ['d1', 'execute']:
    db = sqlite3.connect(db_path)
    db.row_factory = sqlite3.Row
    file = _value_of('--file')
    if file:
        db.execute('PRAGMA foreign_keys = ON')
        with open(file, encoding='utf-8') as f:
            db.executescript(f.read())
        db.commit()
        print('🚣 Executed queries')
        sys.exit(0)
    sql = _value_of('--command') or ''
    out = []
    try:
        for st in _statements(sql):
            rows = [dict(r) for r in db.execute(st).fetchall()]
            out.append({'results': rows, 'success': True, 'meta': {'served_by': 'contract-adapter', 'changes': 0, 'rows_read': len(rows)}})
        db.commit()
    except sqlite3.Error as e:
        print('✘ [ERROR] ' + str(e), file=sys.stderr)
        sys.exit(1)
    if '--json' in args:
        print(json.dumps(out, ensure_ascii=False))
    else:
        print('🚣 Executed ' + str(len(out)) + ' command(s)')
        for o in out:
            _table(o['results'])
    sys.exit(0)
if args[:2] == ['d1', 'export']:
    target = _value_of('--output', '-o')
    if target:
        full = os.path.realpath(os.path.abspath(target))
        if not full.startswith(os.path.realpath(os.environ['TD_SANDBOX'])):
            print('✘ 影の根の外には書かない: ' + target, file=sys.stderr)
            sys.exit(1)
        with open(full, 'w', encoding='utf-8') as f:
            f.write('-- 契約の実例の確かめの控え\\n')
    sys.exit(0)
if args[:2] in (['d1', 'list'], ['d1', 'info']):
    print('[]')
    sys.exit(0)
print('契約の実例の確かめの偽の wrangler は受けない: ' + ' '.join(args), file=sys.stderr)
sys.exit(1)
`

const flagOf = (key: string) => `--${key.replace(/([A-Z])/g, '-$1').toLowerCase()}`

export function argsOf(request: Record<string, unknown> | null, options: { positional?: string[]; repeated?: string[] } = {}): string[] {
  const body = request ?? {}
  const out: string[] = []
  for (const key of options.positional ?? []) if (body[key] !== undefined) out.push(String(body[key]))
  for (const [key, value] of Object.entries(body)) {
    if ((options.positional ?? []).includes(key) || value === undefined || value === null || value === false) continue
    if (value === true) out.push(flagOf(key))
    else if (Array.isArray(value)) {
      if ((options.repeated ?? []).includes(key)) for (const item of value) out.push(flagOf(key), String(item))
      else out.push(flagOf(key), ...value.map(String))
    } else out.push(flagOf(key), String(value))
  }
  return out
}

function lastJson(stdout: string): Record<string, unknown> | null {
  const read = (text: string) => {
    try {
      const value = JSON.parse(text) as unknown
      return value !== null && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : null
    } catch {
      return null
    }
  }
  const whole = read(stdout.trim())
  if (whole) return whole
  const lines = stdout.split('\n').filter((line) => line.trim() !== '')
  return lines.length > 0 ? read(lines[lines.length - 1]) : null
}

export function answerOf(run: ToolRun, exitCodes: number[] = [0]): Answer {
  const code = toolErrorCode(run.stdout)
  if (code !== null) return { error: code }
  const crashed = /Traceback \(most recent call last\)/.test(run.stderr)
  const shown = run.code === 0 || run.stdout.trim() !== ''
  if (exitCodes.includes(run.code) && shown && !crashed) return { response: { exitCode: run.code, ...(lastJson(run.stdout) ?? {}) } }
  if (crashed) {
    const tail = (run.stderr || run.stdout).trim().split('\n').slice(-3).join(' / ')
    throw new Unanswerable(`道具が名前の無い例外で止まった（終了の状態 ${run.code}）: ${tail.slice(0, 300)}`)
  }
  return unnamedStop(run)
}

export async function inShadow(
  options: { learnings?: string[]; copy?: string[]; git?: boolean },
  body: (shadow: ProjectShadow) => Promise<Answer>,
): Promise<Answer> {
  const shadow = await projectShadow(options)
  try {
    return await body(shadow)
  } finally {
    await shadow.cleanup()
  }
}

export function premise(run: ToolRun, what: string, line: ExampleLine): void {
  if (run.code === 0) return
  const tail = (run.stderr || run.stdout).trim().split('\n').slice(-3).join(' / ')
  throw new Unanswerable(`${line.case}: 前提（${what}）を作れない（終了の状態 ${run.code}）: ${tail.slice(0, 300)}`)
}

export function unknownCase(line: ExampleLine): never {
  throw new Unanswerable(`${line.operation}.${line.case}: 前提を決められない例の名前`)
}
