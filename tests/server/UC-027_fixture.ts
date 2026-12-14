import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { expect } from 'vitest'
import app from '../../src/server/index'
import type { Bindings } from '../../src/server/lib/db'
import { issueToken } from '../../src/server/lib/auth'
import { DatabaseSync } from 'node:sqlite'
import { learningD1, sqliteOf } from '../portal/repay_UC-014_sqlite_d1'

export type Json = Record<string, any>
export type Run = { status: number | null; out: string }

export const ROOT = fileURLToPath(new URL('../../', import.meta.url))
const SCRIPTS = path.join(ROOT, 'scripts')
const SECRET = 'test-secret'
const USER = { id: 'u-1', name: '学ぶ人', role: 'MEMBER' }

export const REWRITTEN = (() => {
  const r = spawnSync('python3', ['-c', 'import material_generations as m; print(m.REWRITTEN_FROM)'], {
    cwd: path.join(ROOT, 'scripts'),
    encoding: 'utf8',
  })
  const n = Number(r.stdout.trim())
  if (!Number.isInteger(n)) throw new Error(`書き直した世代の始まりの値を引けない: ${r.stdout}${r.stderr}`)
  return `materials_v${n}`
})()
export const PREVIOUS = ['materials', 'materials_v2', 'materials_v3'] as const

export const mark = (gen: string, topicId: number) => `目印-${gen}-${topicId}`

export const rewrittenHeading = (topicId: number, which: '甲' | '乙') => `### 書き直した${topicId}の見出し${which}`

export interface Ws {
  dir: string
  learning: string
  data: string
  abs(rel: string): string
  readJson(rel: string): any
  writeJson(rel: string, v: unknown): void
  writeText(rel: string, v: string): void
  readText(rel: string): string
  remove(rel: string): void
}

const created: string[] = []

export function makeWorkspace(learning = 'ip', dataName = learning): Ws {
  const dir = fs.mkdtempSync(path.join(tmpdir(), 'uc027-'))
  created.push(dir)
  const src = path.join(ROOT, 'data', learning)
  const skip = new Set([path.join(src, 'pdfs'), path.join(src, 'pages')])
  fs.cpSync(src, path.join(dir, 'data', dataName), { recursive: true, filter: (s) => !skip.has(s) })
  for (const sub of [learning, path.join('materials', learning)]) {
    const f = path.join(ROOT, 'public', 'figures', sub)
    if (fs.existsSync(f)) fs.cpSync(f, path.join(dir, 'public', 'figures', sub.replace(learning, dataName)), { recursive: true })
  }
  const data = `data/${dataName}`
  const from = Number(REWRITTEN.replace('materials_v', ''))
  for (const name of fs.readdirSync(path.join(dir, data))) {
    const v = /^materials_v(\d+)$/.exec(name)
    if (name === 'unit_plans' || (v && Number(v[1]) >= from)) fs.rmSync(path.join(dir, data, name), { recursive: true, force: true })
  }
  const abs = (rel: string) => path.join(dir, rel)
  return {
    dir,
    learning: dataName,
    data,
    abs,
    readJson: (rel) => JSON.parse(fs.readFileSync(abs(rel), 'utf8')),
    readText: (rel) => fs.readFileSync(abs(rel), 'utf8'),
    writeJson: (rel, v) => {
      fs.mkdirSync(path.dirname(abs(rel)), { recursive: true })
      fs.writeFileSync(abs(rel), JSON.stringify(v, null, 2))
    },
    writeText: (rel, v) => {
      fs.mkdirSync(path.dirname(abs(rel)), { recursive: true })
      fs.writeFileSync(abs(rel), v)
    },
    remove: (rel) => fs.rmSync(abs(rel), { recursive: true, force: true }),
  }
}

export function cleanWorkspaces() {
  for (const d of created.splice(0)) fs.rmSync(d, { recursive: true, force: true })
}

export function spawn(ws: Ws, cmd: string, args: string[], env?: NodeJS.ProcessEnv): Run {
  const r = spawnSync(cmd, args, { cwd: ws.dir, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, env: env ?? process.env })
  return { status: r.status, out: `${r.stdout}\n${r.stderr}`.split(ws.dir).join('<ws>') }
}

export const buildSeed = (ws: Ws, data = ws.data, extra: string[] = []) =>
  spawn(ws, 'python3', [path.join(SCRIPTS, 'build_seed.py'), '--data', data, ...extra])
export const attachFigures = (ws: Ws, extra: string[] = [], data = ws.data) =>
  spawn(ws, 'python3', [path.join(SCRIPTS, 'attach_material_figures.py'), '--data', data, ...extra])
export const checkFigureSpecs = (ws: Ws, only: number[], data = ws.data) =>
  spawn(ws, 'python3', [
    path.join(SCRIPTS, 'render_material_figures.py'),
    '--data',
    data,
    '--check',
    ...(only.length ? ['--only', ...only.map(String)] : []),
  ])
const FAKE_NPX = `#!/usr/bin/env python3
import json, os, sqlite3, sys
args = sys.argv[1:]
if 'd1' not in args or '--command' not in args:
    sys.stderr.write('偽の npx は wrangler d1 execute --command だけを受ける: ' + ' '.join(args) + '\\n')
    sys.exit(1)
sql = args[args.index('--command') + 1]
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

export function verifySeed(ws: Ws, exam: string, dbFile: string, extra: string[] = [], data = ws.data): Run {
  const bin = ws.abs('fakebin')
  fs.mkdirSync(bin, { recursive: true })
  fs.writeFileSync(path.join(bin, 'npx'), FAKE_NPX, { mode: 0o755 })
  return spawn(ws, 'python3', [path.join(SCRIPTS, 'verify_seed_remote.py'), '--data', data, '--exam', exam, '--local', ...extra], {
    ...process.env,
    PATH: `${bin}${path.delimiter}${process.env.PATH}`,
    UC027_DB: dbFile,
  })
}

export function seededDbFile(ws: Ws, name: string, ...seeds: string[]): string {
  const file = ws.abs(`${name}.sqlite`)
  fs.rmSync(file, { force: true })
  const db = new DatabaseSync(file)
  applyMigrations(db)
  for (const s of seeds) db.exec(s)
  db.close()
  return file
}
export const withDbFile = <T>(file: string, f: (db: DatabaseSync) => T): T => {
  const db = new DatabaseSync(file)
  try {
    return f(db)
  } finally {
    db.close()
  }
}

function applyMigrations(db: DatabaseSync) {
  db.exec('PRAGMA foreign_keys = ON')
  const dir = path.join(ROOT, 'migrations')
  for (const f of fs.readdirSync(dir).filter((n) => n.endsWith('.sql')).sort())
    for (const st of fs.readFileSync(path.join(dir, f), 'utf8').split(/-->\s*statement-breakpoint/))
      if (st.trim()) db.exec(st)
}

export function resultOf(r: Run): Json | null {
  for (const line of r.out.split('\n').reverse()) {
    if (!line.trim().startsWith('{')) continue
    try {
      return JSON.parse(line)
    } catch {
      continue
    }
  }
  return null
}

export function expectRefused(r: Run, code: string, label: string) {
  expect(r.status, `${label}: 断らずに終了 0 で終わった:\n${r.out}`).not.toBe(0)
  expect(resultOf(r)?.error?.code, `${label}: ToolError の code が ${code} でない:\n${r.out}`).toBe(code)
  expect(String(resultOf(r)?.error?.reason ?? '').length, `${label}: 理由が無い`).toBeGreaterThan(0)
}

export interface Catalog {
  unitName: Map<number, string>
  unitTopics: Map<number, number[]>
  term: Map<number, string>
}

export function catalog(ws: Ws): Catalog {
  const syllabus = ws.readJson(`${ws.data}/syllabus.json`).items as Json[]
  const middleOf = new Map<number, number>()
  const unitName = new Map<number, string>()
  for (const i of syllabus) {
    middleOf.set(i.number, i.middle_no)
    unitName.set(i.middle_no, i.middle)
  }
  const unitTopics = new Map<number, number[]>()
  const term = new Map<number, string>()
  for (const t of ws.readJson(`${ws.data}/topics.json`).topics as Json[]) {
    const u = middleOf.get(t.syllabus_item)
    if (u === undefined) continue
    term.set(t.id, t.term)
    unitTopics.set(u, [...(unitTopics.get(u) ?? []), t.id].sort((a, b) => a - b))
  }
  return { unitName, unitTopics, term }
}

const genFiles = (ws: Ws, gen: string) => {
  const dir = ws.abs(`${ws.data}/${gen}`)
  if (!fs.existsSync(dir)) return []
  return fs
    .readdirSync(dir)
    .filter((n) => n.endsWith('.json'))
    .map((n) => `${ws.data}/${gen}/${n}`)
}

export function entriesOf(ws: Ws, gen: string, topicId: number): Json[] {
  return genFiles(ws, gen).flatMap((f) => (ws.readJson(f).materials as Json[]).filter((m) => m.topic_id === topicId))
}

export function editEntries(ws: Ws, gen: string, topicId: number, edit: (m: Json) => void | 'remove') {
  for (const f of genFiles(ws, gen)) {
    const body = ws.readJson(f)
    if (!(body.materials as Json[]).some((m) => m.topic_id === topicId)) continue
    body.materials = (body.materials as Json[]).filter((m) => (m.topic_id === topicId ? edit(m) !== 'remove' : true))
    ws.writeJson(f, body)
  }
}

export const prependMark = (ws: Ws, gen: string, topicId: number) =>
  editEntries(ws, gen, topicId, (m) => {
    m.explanation = `${mark(gen, topicId)}\n\n${m.explanation}`
  })

export const figureFile = (ws: Ws, topicId: number) => `${ws.data}/material_figures/${topicId}.json`
export const figureSpec = (ws: Ws, topicId: number): Json | null =>
  fs.existsSync(ws.abs(figureFile(ws, topicId))) ? ws.readJson(figureFile(ws, topicId)) : null

export const headingsOf = (detail: string | null | undefined) =>
  String(detail ?? '')
    .split('\n')
    .filter((l) => l.startsWith('### '))

export function placement(body: { explanation?: string | null; detail?: string | null }): [string, string][] {
  const out: [string, string][] = []
  const scan = (text: string | null | undefined, first: string) => {
    let section = first
    for (const line of String(text ?? '').split('\n')) {
      if (first !== 'explanation' && line.startsWith('### ')) section = line.trim()
      for (const m of line.matchAll(/!\[[^\]]*\]\(([^)\s]+)[^)]*\)/g)) out.push([section, m[1]])
    }
  }
  scan(body.explanation, 'explanation')
  scan(body.detail, 'detail の先頭')
  return out
}

export const isFigure = (p: string, topicId: number, figId: number) => p.endsWith(`/${topicId}-${figId}.svg`)

export const planFile = (ws: Ws, unitNo: number) => `${ws.data}/unit_plans/${String(unitNo).padStart(2, '0')}.json`

export function planFor(cat: Catalog, unitNo: number): Json {
  const order = [...(cat.unitTopics.get(unitNo) ?? [])].sort((a, b) => b - a)
  const half = Math.ceil(order.length / 2)
  return {
    unit_no: unitNo,
    unit: cat.unitName.get(unitNo),
    overview: `単元${unitNo}の全体像です。土台から応用へ進みます。`,
    groups: [
      { name: `単元${unitNo}の土台`, description: `単元${unitNo}の土台になる論点です。`, topics: order.slice(0, half) },
      { name: `単元${unitNo}の応用`, description: `単元${unitNo}の土台の上に立つ論点です。`, topics: order.slice(half) },
    ],
    owners: [],
    prerequisites: { [String(order[2])]: [order[0]], [String(order[3])]: [order[1], order[0]] },
  }
}

export const learningOrder = (plan: Json): number[] => (plan.groups as Json[]).flatMap((g) => g.topics)

export const rewrittenMaterial = (topicId: number, term: string): Json => ({
  topic_id: topicId,
  term,
  explanation: `${mark(REWRITTEN, topicId)}\n\n**${term}**を書き直した要点です。\n\n- 書き直した要点の箇条です`,
  detail: `${rewrittenHeading(topicId, '甲')}\n書き直した詳しい説明の一段目です。\n${rewrittenHeading(topicId, '乙')}\n書き直した詳しい説明の二段目です。`,
})

export const SEED = (ws: Ws) => `${ws.data}/seed.sql`

export async function loadSeed(sqlText: string): Promise<D1Database> {
  const d1 = await learningD1()
  const db = sqliteOf(d1)
  db.exec('PRAGMA foreign_keys = ON')
  db.prepare('INSERT INTO users (id, email, name, password_hash, role) VALUES (?, ?, ?, ?, ?)').run(
    USER.id,
    `${USER.id}@example.com`,
    USER.name,
    '-',
    USER.role,
  )
  db.exec(sqlText)
  return d1
}

export function applySeed(d1: D1Database, sqlText: string) {
  sqliteOf(d1).exec(sqlText)
}

export async function topicDetail(d1: D1Database, exam: string, id: number): Promise<Json> {
  const token = await issueToken(SECRET, USER)
  const res = await app.request(
    `/api/topics/${id}`,
    { headers: { Authorization: `Bearer ${token}` } },
    { EXAM: exam, JWT_SECRET: SECRET, DB: d1 } as unknown as Bindings,
  )
  const text = await res.text()
  expect(res.status, `/api/topics/${id} が 200 でない: ${text}`).toBe(200)
  return JSON.parse(text).topic as Json
}

export const rows = (d1: D1Database, sql: string): Json[] => sqliteOf(d1).prepare(sql).all() as Json[]
