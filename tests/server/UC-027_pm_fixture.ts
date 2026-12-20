import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { GATE_FIXTURE, ROOT, lastJsonLine, leavesOf, nodesOf, type Json, type PmItem } from './UC-049_fixture'
import type { Ws } from './UC-027_fixture'

export { lastJsonLine, leavesOf, nodesOf, type Json, type PmItem }

const SCRIPTS = path.join(ROOT, 'scripts')
const FIGURE_PNG = path.join(ROOT, 'tests', 'fixtures', 'pm', 'seed', 'figure.png')

export type Out = { status: number | null; stdout: string; out: string; json: Json | null }

function tracked(rels: string[]): string[] {
  const r = spawnSync('git', ['ls-files', '-z', '--', ...rels], { cwd: ROOT, encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 })
  if (r.status !== 0) throw new Error(`仕込み: 追跡しているファイルを引けない: ${r.stderr}`)
  return r.stdout.split('\0').filter(Boolean)
}

const created: string[] = []

export function pmWorkspace(learning: 'ap' | 'ip' = 'ap'): Ws {
  const dir = fs.mkdtempSync(path.join(tmpdir(), 'uc027pm-'))
  created.push(dir)
  const roots = [`data/${learning}`, `public/figures/${learning}`, `public/figures/materials/${learning}`, 'src/shared/targets.json']
  const skipped = [`data/${learning}/pm/`, `data/${learning}/pdfs/`, `data/${learning}/pages/`, `public/figures/${learning}/pm/`]
  for (const rel of tracked(roots)) {
    if (skipped.some((s) => rel.startsWith(s))) continue
    const from = path.join(ROOT, rel)
    if (!fs.existsSync(from)) continue
    fs.mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true })
    fs.copyFileSync(from, path.join(dir, rel))
  }
  const abs = (rel: string) => path.join(dir, rel)
  const ws: Ws = {
    dir,
    learning,
    data: `data/${learning}`,
    abs,
    readJson: (rel) => JSON.parse(fs.readFileSync(abs(rel), 'utf8')),
    readText: (rel) => fs.readFileSync(abs(rel), 'utf8'),
    writeJson: (rel, v) => {
      fs.mkdirSync(path.dirname(abs(rel)), { recursive: true })
      fs.writeFileSync(abs(rel), `${JSON.stringify(v, null, 2)}\n`)
    },
    writeText: (rel, v) => {
      fs.mkdirSync(path.dirname(abs(rel)), { recursive: true })
      fs.writeFileSync(abs(rel), v)
    },
    remove: (rel) => fs.rmSync(abs(rel), { recursive: true, force: true }),
  }
  return ws
}

export function cleanPmWorkspaces(): void {
  for (const d of created.splice(0)) fs.rmSync(d, { recursive: true, force: true })
}

export const pmDir = (ws: Ws) => `${ws.data}/pm`
export const figureImage = (ws: Ws, caseId: string, figureId: string) => `public/figures/${ws.learning}/pm/${caseId}-${figureId}.png`

export function fixtureCases(): Json[] {
  const dir = path.join(GATE_FIXTURE, 'pm', 'cases')
  return fs
    .readdirSync(dir)
    .filter((n) => n.endsWith('.json'))
    .sort()
    .map((n) => JSON.parse(fs.readFileSync(path.join(dir, n), 'utf8')))
}
export const fixtureJson = (rel: string): Json => JSON.parse(fs.readFileSync(path.join(GATE_FIXTURE, rel), 'utf8'))

export function layPm(ws: Ws): void {
  ws.remove(pmDir(ws))
  fs.cpSync(path.join(GATE_FIXTURE, 'pm'), ws.abs(pmDir(ws)), { recursive: true })
  ws.remove(`public/figures/${ws.learning}/pm`)
  for (const c of fixtureCases()) {
    for (const f of c.figures as Json[]) {
      if (!f.box) continue
      const rel = figureImage(ws, c.id, f.id)
      fs.mkdirSync(path.dirname(ws.abs(rel)), { recursive: true })
      fs.copyFileSync(FIGURE_PNG, ws.abs(rel))
    }
  }
}

function tool(ws: Ws, script: string, args: string[], env?: NodeJS.ProcessEnv): Out {
  const r = spawnSync('python3', [path.join(SCRIPTS, script), ...args], { cwd: ws.dir, encoding: 'utf8', maxBuffer: 256 * 1024 * 1024, env: env ?? process.env, timeout: 300_000 })
  const stdout = r.stdout ?? ''
  return { status: r.status, stdout, out: `${stdout}\n${r.stderr ?? ''}`.split(ws.dir).join('<ws>'), json: lastJsonLine(stdout) }
}

export const buildSeed = (ws: Ws, extra: string[] = []) => tool(ws, 'build_seed.py', ['--data', ws.data, ...extra])
export const checkSeed = (ws: Ws, extra: string[] = []) => tool(ws, 'check_seed.py', ['--data', ws.data, ...extra])

const FAKE_NPX = `#!/usr/bin/env python3
import json, os, sqlite3, sys
args = sys.argv[1:]
if 'd1' not in args or '--command' not in args:
    sys.stderr.write('偽の npx は wrangler d1 execute --command だけを受ける: ' + ' '.join(args) + '\\n')
    sys.exit(1)
sql = args[args.index('--command') + 1]
with open(os.environ['UC027_SQL_LOG'], 'a', encoding='utf-8') as log:
    log.write(sql.replace('\\n', ' ') + '\\n')
db = sqlite3.connect(os.environ['UC027_DB'])
db.row_factory = sqlite3.Row
out, buf = [], ''
for line in sql.replace(';', ';\\n').split('\\n'):
    buf += line + '\\n'
    if sqlite3.complete_statement(buf):
        rows = [dict(r) for r in db.execute(buf).fetchall()]
        out.append({'results': rows, 'success': True, 'meta': {}})
        buf = ''
if buf.strip():
    rows = [dict(r) for r in db.execute(buf).fetchall()]
    out.append({'results': rows, 'success': True, 'meta': {}})
print(json.dumps(out, ensure_ascii=False))
`

export function verifySeed(ws: Ws, dbFile: string, extra: string[] = []): Out & { queries: string[] } {
  const bin = ws.abs('fakebin')
  fs.mkdirSync(bin, { recursive: true })
  fs.writeFileSync(path.join(bin, 'npx'), FAKE_NPX, { mode: 0o755 })
  const log = ws.abs('verify_sql.log')
  fs.writeFileSync(log, '')
  const r = tool(ws, 'verify_seed_remote.py', ['--data', ws.data, '--exam', ws.learning, '--local', ...extra], {
    ...process.env,
    PATH: `${bin}${path.delimiter}${process.env.PATH}`,
    UC027_DB: dbFile,
    UC027_SQL_LOG: log,
  })
  return { ...r, queries: fs.readFileSync(log, 'utf8').split('\n').filter((l) => l.trim() !== '') }
}

export const PM_STATEMENT = /\b(?:INSERT(?:\s+OR\s+\w+)?\s+INTO|DELETE\s+FROM|UPDATE|REPLACE\s+INTO)\s+[`"]?pm_\w+/i
