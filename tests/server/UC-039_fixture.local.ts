import { chmodSync, cpSync, existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, unlinkSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import {
  ACCOUNT,
  OTHER_ACCOUNT,
  ROOT,
  makeShadow,
  makeStorage,
  removeShadows,
  runCommand,
  type LogEntry,
  type Run,
  type Shadow,
  type ShadowOptions,
  type StorageSpec,
  type World,
} from './UC-032_fixture.local'

export { ACCOUNT, OTHER_ACCOUNT, ROOT, removeShadows, type LogEntry, type Run, type Shadow, type World }

const PROJECTS = JSON.parse(readFileSync(join(ROOT, 'scripts', 'pages_projects.json'), 'utf8')) as Record<string, any>
export const REGISTRY = JSON.parse(readFileSync(join(ROOT, 'src', 'shared', 'targets.json'), 'utf8')) as Record<string, any>
export const LEARNINGS = Object.keys(REGISTRY).filter((k) => !k.startsWith('_'))

const SECRET_VALUES: string[] = (() => {
  const out = new Set<string>()
  const walk = (v: unknown) => {
    if (typeof v === 'string' && v.length >= 3) out.add(v)
    else if (v && typeof v === 'object') for (const x of Object.values(v)) walk(x)
  }
  walk(PROJECTS)
  return [...out].sort((a, b) => b.length - a.length)
})()
export const projectOf = (key: string): { db?: string; project?: string; url?: string } => PROJECTS[key] ?? {}

export function redact(text: string): string {
  let out = text
  for (const v of SECRET_VALUES) out = out.split(v).join('<値>')
  return out.replace(/[0-9a-f]{32}/g, '<値>').slice(-1500)
}

export const FAKE_SSO_SECRET = 'uc039-fake-sso-secret-0123456789abcdef'

export const placeFakeSsoSecret = (s: Shadow39): void => s.write('.sso_secret.local', `${FAKE_SSO_SECRET}\n`)

const WRANGLER_FRONT = String.raw`#!/usr/bin/env bash
if [ "$1" = whoami ] && [ "$STUB_WHOAMI_SEVERAL" = 1 ]; then
  set -o pipefail
  "__ORIG__" "$@" | awk -v other="__OTHER__" '/│ Personal/ { print "│ Other        │ " other " │" } { print }'
  exit $?
fi
if [ "$1" = d1 ]; then
  name="$3"; [ "$2" = migrations ] && name="$4"
  side=local; for a in "$@"; do [ "$a" = --remote ] && side=remote; done
  f="$STUB_SANDBOX/db/$side/$name.sqlite"
  if [ -f "$f" ]; then if [ "$side" = remote ]; then export STUB_DB_REMOTE="$f"; else export STUB_DB_LOCAL="$f"; fi; fi
  if [ "$2" = migrations ] && [ "$3" = apply ] && [ "$STUB_APPLY_MIGRATIONS" = 1 ]; then
    db="$STUB_DB_LOCAL"; [ "$side" = remote ] && db="$STUB_DB_REMOTE"
    for m in "$STUB_MIGRATIONS_DIR"/*.sql; do
      python3 -c 'import sqlite3,sys; c=sqlite3.connect(sys.argv[1]); c.execute("INSERT OR IGNORE INTO d1_migrations (name) VALUES (?)", (sys.argv[2],)); c.commit()' "$db" "$(basename "$m")"
    done
  fi
fi
if [ "$1" = pages ] && [ "$2" = project ] && [ "$3" = list ] && [ "$STUB_PROJECTS_EXIST" = 1 ]; then
  python3 -c 'import json,sys; p=json.load(open(sys.argv[1])); [print("│ " + v["project"] + " │ " + v["project"] + ".pages.dev │ No │ 1 day ago │") for k, v in p.items() if isinstance(v, dict) and v.get("project")]' "$STUB_SANDBOX/root/scripts/pages_projects.json"
fi
if [ "$1" = pages ] && [ "$2" = secret ] && [ "$3" = put ]; then
  d="$STUB_SANDBOX/secrets"; mkdir -p "$d"
  n=$(ls "$d" | grep -c "^$4\." || true)
  cat > "$d/$4.$n"
fi
if [ "$1" = d1 ] && [ "$2" = export ] && [ -n "$STUB_EXPORT_ROWS" ]; then
  "__ORIG__" "$@"; code=$?
  out=""; prev=""
  for a in "$@"; do
    case "$prev" in --output|-o) out="$a" ;; esac
    case "$a" in --output=*) out=$(printf '%s' "$a" | sed 's/^--output=//') ;; esac
    prev="$a"
  done
  if [ "$code" = 0 ] && [ -n "$out" ] && [ -f "$out" ]; then
    for i in $(seq 1 "$STUB_EXPORT_ROWS"); do printf 'INSERT INTO "uc039_rows" VALUES(%s);\n' "$i" >> "$out"; done
  fi
  exit "$code"
fi
exec "__ORIG__" "$@"
`

export type Shadow39 = Shadow & {
  path: (rel: string) => string
  write: (rel: string, content: string) => void
}

const pythonWrap = (name: string, code: number) => `#!/usr/bin/env python3
import json, os, sys
with open(os.environ["STUB_LOG"], "a", encoding="utf-8") as f:
    f.write(json.dumps({"tool": ${JSON.stringify(name)}, "argv": sys.argv[1:], "mode": "wrapped"}) + "\\n")
sys.exit(${code})
`
const bashWrap = (name: string, code: number) => `#!/usr/bin/env bash
args=""
for a in "$@"; do args="$args,\\"$a\\""; done
printf '{"tool":"${name}","argv":[%s],"mode":"wrapped"}\\n' "\${args#,}" >> "$STUB_LOG"
exit ${code}
`

export function shadow39(name: string, opts: Partial<ShadowOptions> & { wrap?: Record<string, number> } = {}): Shadow39 {
  const s = makeShadow(`uc039-${name}`, { copy: ['scripts', 'src', 'portal'], ...opts })
  for (const entry of readdirSync(s.root)) {
    const at = join(s.root, entry)
    if (!lstatSync(at).isSymbolicLink()) continue
    if (/^\.(env|sso_secret|dev\.vars)/.test(entry)) {
      unlinkSync(at)
      continue
    }
    const target = join(ROOT, entry)
    const dir = existsSync(target) && lstatSync(target).isDirectory()
    if (!dir || ['migrations', 'contracts'].includes(entry)) {
      unlinkSync(at)
      if (existsSync(target)) cpSync(target, at, { recursive: true })
    }
  }
  for (const secret of readdirSync(join(s.root, 'portal')).filter((n) => /^\.(env|dev\.vars|sso)/.test(n))) rmSync(join(s.root, 'portal', secret), { force: true })
  for (const stub of [join(s.root, 'node_modules', 'wrangler', 'bin', 'wrangler.js'), join(s.dir, 'unpinned-wrangler.js')]) {
    const orig = stub.replace(/\.js$/, '.orig.js')
    renameSync(stub, orig)
    writeFileSync(stub, WRANGLER_FRONT.split('__ORIG__').join(orig).split('__OTHER__').join(OTHER_ACCOUNT))
    chmodSync(stub, 0o755)
  }
  renameSync(join(s.bin, 'npx'), join(s.bin, 'npx-uc032'))
  writeFileSync(
    join(s.bin, 'npx'),
    `#!/usr/bin/env bash\nfor a in "$@"; do case "$a" in -*) ;; wrangler*) shift_to=1; break ;; *) break ;; esac; done\nif [ -n "$shift_to" ]; then\n  while [ $# -gt 0 ]; do case "$1" in wrangler*) shift; break ;; *) shift ;; esac; done\n  exec "${join(s.root, 'node_modules', '.bin', 'wrangler')}" "$@"\nfi\nexec "${join(s.bin, 'npx-uc032')}" "$@"\n`,
  )
  chmodSync(join(s.bin, 'npx'), 0o755)
  for (const [file, code] of Object.entries(opts.wrap ?? {})) {
    const at = join(s.root, 'scripts', file)
    writeFileSync(at, file.endsWith('.py') ? pythonWrap(file, code) : bashWrap(file, code))
    chmodSync(at, 0o755)
  }
  return {
    ...s,
    path: (rel) => join(s.root, rel),
    write: (rel, content) => {
      const at = join(s.root, rel)
      mkdirSync(dirname(at), { recursive: true })
      rmSync(at, { force: true })
      writeFileSync(at, content)
    },
  }
}

export const SEVERAL_ACCOUNTS: Record<string, string> = { STUB_WHOAMI_SEVERAL: '1' }

const SANDBOX: string | null =
  process.platform === 'darwin' && existsSync('/usr/bin/sandbox-exec')
    ? `(version 1)(allow default)(deny network-outbound (remote ip "*:*"))(allow network-outbound (remote ip "localhost:*"))(deny file-write* (subpath ${JSON.stringify(dirname(ROOT))}))`
    : null

export const ENV_ACCOUNT_DIFFERS: World = { accountEnv: OTHER_ACCOUNT }

export function runTool(s: Shadow39, script: string, args: string[] = [], world: World = {}, env: Record<string, string> = {}): Promise<Run> {
  world = { accountEnv: null, ...world }
  const interpreter = script.endsWith('.py') ? 'python3' : 'bash'
  const [command, prefix] = SANDBOX ? ['sandbox-exec', ['-p', SANDBOX, interpreter]] : [interpreter, []]
  const noProxy = env.NO_PROXY ?? env.no_proxy
  if (noProxy !== undefined) world = { ...world, noProxy }
  const saved = Object.fromEntries(Object.keys(env).map((k) => [k, process.env[k]]))
  Object.assign(process.env, env)
  try {
    return runCommand(s, command, [...prefix, join(s.root, 'scripts', script), ...args], world)
  } finally {
    for (const [k, v] of Object.entries(saved)) {
      if (v === undefined) delete process.env[k]
      else process.env[k] = v
    }
  }
}

const isWrangler = (e: LogEntry) => e.tool === 'pinned' || e.tool === 'unpinned'
const argv = (e: LogEntry): string[] => (Array.isArray(e.argv) ? e.argv : [e.argv])
export const wranglerCalls = (r: Run) => r.log.filter(isWrangler).map(argv)
export const wrappedCalls = (r: Run, file: string) => r.log.filter((e) => e.tool === file).map(argv)
export const firstIndex = (r: Run, pred: (e: LogEntry, a: string[]) => boolean) => r.log.findIndex((e) => pred(e, argv(e)))
export const storageWrites = (r: Run) =>
  wranglerCalls(r).filter(
    (a) =>
      a[0] === 'd1' &&
      ((a[1] === 'migrations' && a[2] === 'apply') || (a[1] === 'execute' && (a.includes('--file') || /\b(update|insert|delete|create|drop|alter)\b/i.test(a.join(' '))))),
  )
export const storageCalls = (r: Run) => wranglerCalls(r).filter((a) => a[0] === 'd1')
export const pagesCalls = (r: Run) => wranglerCalls(r).filter((a) => a[0] === 'pages')
export const crashed = (r: Run) => /Traceback \(most recent call last\)/.test(r.out)
export function secretsPut(s: Shadow39): Record<string, string[]> {
  const dir = join(s.dir, 'secrets')
  if (!existsSync(dir)) return {}
  const out: Record<string, string[]> = {}
  for (const f of readdirSync(dir).sort()) {
    const m = /^(.*)\.(\d+)$/.exec(f)
    if (!m) continue
    ;(out[m[1]] ??= [])[Number(m[2])] = readFileSync(join(dir, f), 'utf8').trim()
  }
  return out
}
export const readOut = (s: Shadow39, rel: string) => (existsSync(s.path(rel)) ? readFileSync(s.path(rel), 'utf8') : null)

export const dbFile = (s: Shadow39, side: 'remote' | 'local', name: string) => join(s.dir, 'db', side, `${name}.sqlite`)
const PORTAL_SQL = readdirSync(join(ROOT, 'portal', 'migrations'))
  .filter((n) => n.endsWith('.sql'))
  .sort()
  .map((n) => readFileSync(join(ROOT, 'portal', 'migrations', n), 'utf8'))

export function learningDb(s: Shadow39, side: 'remote' | 'local', key: string, spec: StorageSpec = {}): string {
  const file = dbFile(s, side, projectOf(key).db!)
  mkdirSync(dirname(file), { recursive: true })
  if (!existsSync(file)) makeStorage(file, spec)
  return file
}
export function portalDb(s: Shadow39, side: 'remote' | 'local'): string {
  const file = dbFile(s, side, projectOf('_portal').db!)
  mkdirSync(dirname(file), { recursive: true })
  if (!existsSync(file)) {
    const db = new DatabaseSync(file, { enableForeignKeyConstraints: false })
    try {
      db.exec('CREATE TABLE d1_migrations (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT UNIQUE, applied_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP NOT NULL)')
      for (const sql of PORTAL_SQL) for (const st of sql.split(/-->\s*statement-breakpoint/)) if (st.trim()) db.exec(st)
    } finally {
      db.close()
    }
  }
  return file
}
export function sql(file: string, text: string): void {
  const db = new DatabaseSync(file, { enableForeignKeyConstraints: false })
  try {
    db.exec(text)
  } finally {
    db.close()
  }
}
export function rows(file: string, query: string): Record<string, unknown>[] {
  const db = new DatabaseSync(file, { enableForeignKeyConstraints: false })
  try {
    return db.prepare(query).all() as Record<string, unknown>[]
  } finally {
    db.close()
  }
}

export const BACKUPS = 'backups'
export const DIST = 'dist'
export const PORTAL_DIST = 'portal/dist'
