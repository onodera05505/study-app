import type { DatabaseSync } from 'node:sqlite'
import app from '../../src/server/index'
import type { Bindings } from '../../src/server/lib/db'
import { issueToken } from '../../src/server/lib/auth'
import targets from '../../src/shared/targets.json'
import { SECRET, d1Of, migrated } from './UC-002_sqlite_fixture'

export type Json = any

export type PmField = { code: string; name: string; required: boolean }

export function registryFields(learning = 'ap'): PmField[] {
  const entry = (targets as unknown as Record<string, { pm?: { fields?: PmField[] } }>)[learning]
  const fields = entry?.pm?.fields
  if (!fields || fields.length === 0) throw new Error(`登録簿の ${learning} に午後の分野が無い`)
  return fields
}

export const ME = { id: 'u-pm-1', name: '学ぶ人', role: 'MEMBER' }
export const OTHER = { id: 'u-pm-2', name: '別の人', role: 'MEMBER' }
type Who = typeof ME

export type PmWorld = { db: DatabaseSync; env: Bindings }

export function pmWorld(learning = 'ap'): PmWorld {
  const db = migrated()
  for (const u of [ME, OTHER]) {
    db.prepare('INSERT INTO users (id, email, name, password_hash, role) VALUES (?, ?, ?, ?, ?)').run(u.id, `${u.id}@example.com`, u.name, '-', u.role)
  }
  const env = { EXAM: learning, JWT_SECRET: SECRET, DB: d1Of(db) } as unknown as Bindings
  return { db, env }
}

export type CaseSpec = { id: string; field: string; title?: string; examLabel?: string; citation?: string; modified?: boolean }

export const LEAF_A = (caseId: string) => `${caseId}-s1-a`
export const LEAF_2 = (caseId: string) => `${caseId}-s2`

export function putCase(w: PmWorld, c: CaseSpec): void {
  const exam = c.id.split('-')[0]
  const number = Number(c.id.slice(-2))
  const examLabel = c.examLabel ?? `${exam} の回`
  w.db
    .prepare('INSERT INTO pm_cases (id, exam, exam_label, number, field, title, body, citation, modified) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
    .run(c.id, exam, examLabel, number, c.field, c.title ?? `${c.id} の題`, `〔現状〕\n\n${c.id} の本文に ［ a ］ がある。`, c.citation ?? `${examLabel} 応用情報技術者試験 午後 問${number}`, c.modified ? 1 : 0)
  const item = w.db.prepare(
    'INSERT INTO pm_items (id, case_id, parent_id, level, label, position, prompt, answer_form, char_limit, choices_json, answer_example, answer_alts_json) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
  )
  item.run(`${c.id}-s1`, c.id, null, 1, '設問1', 1, '本文中の a に入れる字句を答えよ。', null, null, null, null, null)
  item.run(LEAF_A(c.id), c.id, `${c.id}-s1`, 2, 'a', 1, null, 'blank', null, null, 'WAF', '[]')
  item.run(LEAF_2(c.id), c.id, null, 1, '設問2', 2, '目的を 30 字以内で述べよ。', 'text', 30, null, '不正なスクリプトの実行を防ぐため', '["スクリプトを動かさないため"]')
}

export function retireCase(w: PmWorld, caseId: string): void {
  w.db.prepare('UPDATE pm_cases SET retired = 1 WHERE id = ?').run(caseId)
  w.db.prepare('UPDATE pm_items SET retired = 1 WHERE case_id = ?').run(caseId)
}

export function putExplanation(w: PmWorld, itemId: string, points: { id: string; text: string }[], reasoning = '本文の〔現状〕を読む。'): void {
  w.db
    .prepare('INSERT INTO pm_explanations (item_id, where_to_read_json, reasoning, points_json, pitfalls_json) VALUES (?, ?, ?, ?, ?)')
    .run(itemId, JSON.stringify([{ heading: '現状' }]), reasoning, JSON.stringify(points), JSON.stringify(['よくある取り違え。']))
}

export function putGuide(w: PmWorld, field: string, overview: string, body: string): void {
  w.db.prepare('INSERT INTO pm_guides (field, overview, body) VALUES (?, ?, ?)').run(field, overview, body)
}

export type AttemptSpec = {
  id: string
  user?: Who
  caseId: string
  status: 'answering' | 'revealed' | 'scored'
  startedAt: number
  scores?: [number, number]
  answers?: [string, string]
  checked?: [string[], string[]]
}

export function putAttempt(w: PmWorld, a: AttemptSpec): void {
  const revealed = a.status === 'answering' ? null : a.startedAt + 100
  const scored = a.status === 'scored' ? a.startedAt + 200 : null
  w.db
    .prepare('INSERT INTO pm_attempts (id, user_id, case_id, status, started_at, saved_at, revealed_at, scored_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
    .run(a.id, (a.user ?? ME).id, a.caseId, a.status, a.startedAt, a.startedAt + 50, revealed, scored)
  const answers = a.answers ?? ['答えa', '答え2']
  const leaves = [LEAF_A(a.caseId), LEAF_2(a.caseId)]
  leaves.forEach((itemId, i) => {
    const shown = a.status !== 'answering'
    w.db
      .prepare(
        'INSERT INTO pm_attempt_answers (attempt_id, item_id, answer_text, answer_example, answer_alts_json, points_json, self_score, points_checked_json) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
      )
      .run(
        a.id,
        itemId,
        answers[i],
        shown ? (i === 0 ? 'WAF' : '不正なスクリプトの実行を防ぐため') : null,
        shown ? '[]' : null,
        shown ? JSON.stringify([{ id: 'p1', text: `観点${i + 1}` }]) : null,
        a.status === 'scored' ? (a.scores ?? [2, 2])[i] : null,
        a.status === 'scored' ? JSON.stringify((a.checked ?? [[], []])[i]) : null,
      )
  })
}

export async function bearer(who: Who): Promise<string> {
  return `Bearer ${await issueToken(SECRET, who)}`
}

export async function call(w: PmWorld, method: string, path: string, who: Who | null = ME, body?: unknown): Promise<Response> {
  const headers: Record<string, string> = {}
  if (who) headers.Authorization = await bearer(who)
  if (body !== undefined) headers['Content-Type'] = 'application/json'
  return app.request(path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) }, w.env)
}

export async function ok(w: PmWorld, path: string, who: Who = ME): Promise<Json> {
  const res = await call(w, 'GET', path, who)
  if (res.status !== 200) throw new Error(`GET ${path} が ${res.status}: ${await res.text()}`)
  return res.json()
}

export async function refusal(res: Response): Promise<{ status: number; code: string | null; body: Json }> {
  const header = res.headers.get('X-Error-Code')
  const text = await res.text()
  let body: Json = null
  try {
    body = JSON.parse(text)
  } catch {
    body = text
  }
  return { status: res.status, code: header ?? (body && typeof body === 'object' ? (body.code ?? null) : null), body }
}

export const fieldOf = (list: Json, code: string) => {
  const f = (list.fields as Json[]).find((x) => x.code === code)
  if (!f) throw new Error(`午後の分野 ${code} が一覧に無い`)
  return f
}
