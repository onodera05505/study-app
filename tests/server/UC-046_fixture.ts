import type { DatabaseSync } from 'node:sqlite'
import { expect } from 'vitest'
import app from '../../src/server/index'
import type { Bindings } from '../../src/server/lib/db'
import { issueToken } from '../../src/server/lib/auth'
import { learningD1, sqliteOf } from '../portal/repay_UC-014_sqlite_d1'

export type Json = any

export const SECRET = 'uc046-secret'
export const ME = { id: 'u-pm-1', name: '学ぶ人', role: 'MEMBER' }
export const OTHER = { id: 'u-pm-2', name: '別の人', role: 'MEMBER' }

export type FigureSpec = { id: string; label: string; position: number; image: string | null; tableMd: string | null; description: string }
export type LeafSpec = {
  answerForm: 'choice' | 'blank' | 'text' | 'number'
  charLimit: number | null
  choices: Record<string, string> | null
  choose?: 'one' | 'many'
  answerExample: string
  alternatives: string[]
  note?: string
  explanation: {
    whereToRead: Array<{ heading: string } | { figure: string }>
    reasoning: string
    points: Array<{ id: string; text: string }>
    pitfalls: string[]
    topics: number[]
  } | null
}
export type ItemSpec = { id: string; parentId: string | null; level: number; label: string; position: number; prompt: string | null; leaf: LeafSpec | null }
export type CaseSpec = {
  id: string
  exam: string
  examLabel: string
  number: number
  field: string
  title: string
  citation: string
  modified: boolean
  body: string
  figures: FigureSpec[]
  items: ItemSpec[]
  review: { intent: string; review: string | null; source: string } | null
}

export const CASE_ID = '2025r07a-pm01'
export const S1 = `${CASE_ID}-s1`
export const S1A = `${CASE_ID}-s1-a`
export const S2 = `${CASE_ID}-s2`
export const S3 = `${CASE_ID}-s3`
export const S3_1 = `${CASE_ID}-s3-1`
export const S3_1B = `${CASE_ID}-s3-1-b`
export const S3_2 = `${CASE_ID}-s3-2`
export const LEAVES = [S1A, S2, S3_1B, S3_2]

export const CASE: CaseSpec = {
  id: CASE_ID,
  exam: '2025r07a',
  examLabel: '令和7年度 秋期',
  number: 1,
  field: 'security',
  title: 'Web アプリケーションのセキュリティ対策',
  citation: '令和7年度 秋期 応用情報技術者試験 午後 問1',
  modified: false,
  body: '〔現状のシステム〕\n\nA 社は、会員向けの Web サイトを運営しており、Web サーバの前段に ［ a ］ を置いている（図1）。\n\n〔対策の検討〕\n\n検討した対策を表1 に示す。',
  figures: [
    { id: 'fig1', label: '図1', position: 1, image: '/figures/ap/pm/2025r07a-pm01-fig1.png', tableMd: null, description: '利用者の端末から Web サーバと DB サーバへの経路を示す構成図' },
    { id: 'tbl1', label: '表1', position: 2, image: null, tableMd: '| 対策 | 目的 |\n| --- | --- |\n| 入力値の検査 | 不正な入力を防ぐ |', description: '検討した対策と目的の一覧' },
  ],
  items: [
    { id: S1, parentId: null, level: 1, label: '設問1', position: 1, prompt: '本文中の a に入れる適切な字句を答えよ。', leaf: null },
    {
      id: S1A,
      parentId: S1,
      level: 2,
      label: 'a',
      position: 1,
      prompt: null,
      leaf: {
        answerForm: 'blank',
        charLimit: null,
        choices: null,
        answerExample: 'WAF',
        alternatives: [],
        explanation: {
          whereToRead: [{ heading: '現状のシステム' }, { figure: '図1' }],
          reasoning: '図1 の Web サーバの前段に置く機器を問うている。',
          pitfalls: ['IDS は検知だけで遮断しない。'],
          points: [{ id: 'p1', text: 'Web アプリケーションの前段で通信を検査する仕組みの名前' }],
          topics: [],
        },
      },
    },
    {
      id: S2,
      parentId: null,
      level: 1,
      label: '設問2',
      position: 2,
      prompt: '下線①の対策の目的を 30 字以内で述べよ。',
      leaf: {
        answerForm: 'text',
        charLimit: 30,
        choices: null,
        answerExample: '利用者のブラウザで不正なスクリプトが実行されることを防ぐため',
        alternatives: ['不正なスクリプトを利用者のブラウザで動かさないため'],
        explanation: {
          whereToRead: [{ heading: '対策の検討' }, { figure: '表1' }],
          reasoning: '表1 の対策と目的の対応を読む。',
          pitfalls: ['対策の手段だけを書いて目的を書かない。'],
          points: [
            { id: 'p1', text: 'ブラウザで実行される' },
            { id: 'p2', text: '不正なスクリプト' },
          ],
          topics: [],
        },
      },
    },
    { id: S3, parentId: null, level: 1, label: '設問3', position: 3, prompt: '〔対策の検討〕について答えよ。', leaf: null },
    { id: S3_1, parentId: S3, level: 2, label: '(1)', position: 1, prompt: '本文中の b に入れる字句を答えよ。', leaf: null },
    {
      id: S3_1B,
      parentId: S3_1,
      level: 3,
      label: 'b',
      position: 1,
      prompt: null,
      leaf: {
        answerForm: 'blank',
        charLimit: null,
        choices: null,
        answerExample: 'プレースホルダ',
        alternatives: [],
        explanation: {
          whereToRead: [{ heading: '対策の検討' }],
          reasoning: 'SQL 文の組み立て方を問うている。',
          pitfalls: [],
          points: [{ id: 'p1', text: '値を後から埋める仕組み' }],
          topics: [],
        },
      },
    },
    {
      id: S3_2,
      parentId: S3,
      level: 2,
      label: '(2)',
      position: 2,
      prompt: '適切な対策を解答群の中から選べ。',
      leaf: {
        answerForm: 'choice',
        charLimit: null,
        choices: { ア: '入力値の検査', イ: '通信の暗号化', ウ: '定期的なバックアップ', エ: '権限の分離' },
        answerExample: 'ア',
        alternatives: [],
        explanation: {
          whereToRead: [{ figure: '表1' }],
          reasoning: '表1 の対策のうち入力に関わる物を選ぶ。',
          pitfalls: [],
          points: [{ id: 'p1', text: '入力に関わる対策を選んでいる' }],
          topics: [],
        },
      },
    },
  ],
  review: {
    intent: '情報セキュリティの基本的な対策の理解を問う。',
    review: '設問2 は対策と目的の対応が曖昧な答えが多かった。',
    source: '令和7年度 秋期 応用情報技術者試験 午後 問1 の出題趣旨と採点講評（要約）',
  },
}

export const MODIFIED_CASE: CaseSpec = {
  id: '2024r06a-pm01',
  exam: '2024r06a',
  examLabel: '令和6年度 秋期',
  number: 1,
  field: 'security',
  title: '社内ネットワークの認証',
  citation: '令和6年度 秋期 応用情報技術者試験 午後 問1',
  modified: true,
  body: '〔社内ネットワーク〕\n\nB 社は、社内の利用者を ［ a ］ で認証している。',
  figures: [],
  items: [
    { id: '2024r06a-pm01-s1', parentId: null, level: 1, label: '設問1', position: 1, prompt: '本文中の a に入れる字句を答えよ。', leaf: null },
    {
      id: '2024r06a-pm01-s1-a',
      parentId: '2024r06a-pm01-s1',
      level: 2,
      label: 'a',
      position: 1,
      prompt: null,
      leaf: {
        answerForm: 'blank',
        charLimit: null,
        choices: null,
        answerExample: 'RADIUS',
        alternatives: [],
        explanation: {
          whereToRead: [{ heading: '社内ネットワーク' }],
          reasoning: '認証の仕組みの名前を問うている。',
          pitfalls: [],
          points: [{ id: 'p1', text: '認証の仕組みの名前' }],
          topics: [],
        },
      },
    },
  ],
  review: { intent: '認証の仕組みの理解を問う。', review: null, source: '令和6年度 秋期 応用情報技術者試験 午後 問1 の出題趣旨（要約）' },
}

export const OTHER_LEAF = '2024r06a-pm01-s1-a'

export const ANSWER_FIELDS = ['answerExample', 'alternatives', 'points', 'explanation', 'reasoning', 'pitfalls', 'whereToRead', 'caseReview', 'intent', 'review', 'answer_example', 'points_json']

export function putPmCase(db: DatabaseSync, c: CaseSpec): void {
  db.prepare('INSERT INTO pm_cases (id, exam, exam_label, number, field, title, body, citation, modified) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)').run(
    c.id,
    c.exam,
    c.examLabel,
    c.number,
    c.field,
    c.title,
    c.body,
    c.citation,
    c.modified ? 1 : 0,
  )
  for (const f of c.figures) {
    db.prepare('INSERT INTO pm_case_figures (case_id, id, label, position, image, table_md, description) VALUES (?, ?, ?, ?, ?, ?, ?)').run(
      c.id,
      f.id,
      f.label,
      f.position,
      f.image,
      f.tableMd,
      f.description,
    )
  }
  for (const i of c.items) {
    db.prepare(
      'INSERT INTO pm_items (id, case_id, parent_id, level, label, position, prompt, answer_form, char_limit, choices_json, answer_example, answer_alts_json, answer_note) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
    ).run(
      i.id,
      c.id,
      i.parentId,
      i.level,
      i.label,
      i.position,
      i.prompt,
      i.leaf?.answerForm ?? null,
      i.leaf?.charLimit ?? null,
      i.leaf?.choices ? JSON.stringify(i.leaf.choices) : null,
      i.leaf?.answerExample ?? null,
      i.leaf ? JSON.stringify(i.leaf.alternatives) : null,
      i.leaf?.note ?? null,
    )
    if (i.leaf?.choose) db.prepare('UPDATE pm_items SET choose = ? WHERE id = ?').run(i.leaf.choose, i.id)
    const e = i.leaf?.explanation
    if (e) {
      db.prepare('INSERT INTO pm_explanations (item_id, where_to_read_json, reasoning, points_json, pitfalls_json) VALUES (?, ?, ?, ?, ?)').run(
        i.id,
        JSON.stringify(e.whereToRead),
        e.reasoning,
        JSON.stringify(e.points),
        JSON.stringify(e.pitfalls),
      )
      e.topics.forEach((t, n) => db.prepare('INSERT INTO pm_item_topics (item_id, topic_id, position) VALUES (?, ?, ?)').run(i.id, t, n + 1))
    }
  }
  if (c.review) {
    db.prepare('INSERT INTO pm_case_reviews (case_id, intent, review, source) VALUES (?, ?, ?, ?)').run(c.id, c.review.intent, c.review.review, c.review.source)
  }
}

export function retireCase(db: DatabaseSync, caseId: string): void {
  db.prepare('UPDATE pm_cases SET retired = 1 WHERE id = ?').run(caseId)
  db.prepare('UPDATE pm_items SET retired = 1 WHERE case_id = ?').run(caseId)
}

export function putUser(db: DatabaseSync, u: { id: string; name: string; role: string }): void {
  db.prepare('INSERT INTO users (id, email, name, password_hash, role) VALUES (?, ?, ?, ?, ?)').run(u.id, `${u.id}@example.com`, u.name, '-', u.role)
}

export type PmWorld = {
  db: DatabaseSync
  env: Bindings
  call: (method: string, path: string, body?: unknown, as?: { id: string; name: string; role: string } | null) => Promise<{ status: number; code: string | null; json: Json }>
}

export async function pmWorld(options: { exam?: string; cases?: CaseSpec[] } = {}): Promise<PmWorld> {
  const d1 = await learningD1()
  const db = sqliteOf(d1)
  const env = { EXAM: options.exam ?? 'ap', JWT_SECRET: SECRET, DB: d1 } as unknown as Bindings
  putUser(db, ME)
  putUser(db, OTHER)
  for (const c of options.cases ?? [CASE, MODIFIED_CASE]) putPmCase(db, c)
  const call: PmWorld['call'] = async (method, path, body, as = ME) => {
    const headers: Record<string, string> = {}
    if (as) headers.Authorization = `Bearer ${await issueToken(SECRET, as)}`
    if (body !== undefined) headers['Content-Type'] = 'application/json'
    const res = await app.request(path, { method, headers, body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body) }, env)
    const text = await res.text()
    let json: Json = null
    try {
      json = JSON.parse(text)
    } catch {
      json = null
    }
    const code = res.headers.get('X-Error-Code') ?? (json && typeof json.code === 'string' ? json.code : null)
    return { status: res.status, code, json }
  }
  return { db, env, call }
}

export async function ok(w: PmWorld, method: string, path: string, body?: unknown, as = ME): Promise<Json> {
  const r = await w.call(method, path, body, as)
  expect(r.status, `${method} ${path} が ${r.status}: ${JSON.stringify(r.json)}`).toBe(200)
  return r.json
}

export const openCase = (w: PmWorld, id = CASE_ID, as = ME) => ok(w, 'GET', `/api/pm/cases/${id}`, undefined, as)
export const start = (w: PmWorld, id = CASE_ID, as = ME) => ok(w, 'POST', `/api/pm/cases/${id}/attempts`, {}, as)
export const readAttempt = (w: PmWorld, id: string, as = ME) => ok(w, 'GET', `/api/pm/attempts/${id}`, undefined, as)
export const save = (w: PmWorld, id: string, answers: Array<{ itemId: string; text: string }>, as = ME) =>
  ok(w, 'PUT', `/api/pm/attempts/${id}/answers`, { answers }, as)
export const reveal = (w: PmWorld, id: string, answers: Array<{ itemId: string; text: string }>, as = ME) =>
  ok(w, 'POST', `/api/pm/attempts/${id}/reveal`, { answers }, as)
export const score = (w: PmWorld, id: string, scores: Array<{ itemId: string; selfScore: unknown; pointsChecked: string[] }>, as = ME) =>
  ok(w, 'PUT', `/api/pm/attempts/${id}/scores`, { scores }, as)

export const ALL_GOOD = LEAVES.map((itemId) => ({ itemId, selfScore: 2, pointsChecked: ['p1'] }))

export const answerMap = (attempt: Json): Record<string, string> =>
  Object.fromEntries((attempt.answers as Array<{ itemId: string; text: string }>).map((a) => [a.itemId, a.text]))

export const filled = (attempt: Json): Record<string, string> => Object.fromEntries(Object.entries(answerMap(attempt)).filter(([, text]) => text !== ''))

export const scoreMap = (attempt: Json): Record<string, { selfScore: number; pointsChecked: string[] }> =>
  Object.fromEntries(
    ((attempt.scores ?? []) as Array<{ itemId: string; selfScore: number; pointsChecked: string[] }>).map((s) => [s.itemId, { selfScore: s.selfScore, pointsChecked: s.pointsChecked }]),
  )

export function keysDeep(value: unknown, out = new Set<string>()): Set<string> {
  if (Array.isArray(value)) value.forEach((v) => keysDeep(v, out))
  else if (value && typeof value === 'object')
    for (const [k, v] of Object.entries(value)) {
      if (v !== null && !(Array.isArray(v) && v.length === 0)) out.add(k)
      keysDeep(v, out)
    }
  return out
}

export function stringsDeep(value: unknown, out: string[] = []): string[] {
  if (typeof value === 'string') out.push(value)
  else if (Array.isArray(value)) value.forEach((v) => stringsDeep(v, out))
  else if (value && typeof value === 'object') Object.values(value).forEach((v) => stringsDeep(v, out))
  return out
}

export const SECRET_TEXTS = (c: CaseSpec): string[] => {
  const out: string[] = []
  for (const i of c.items) {
    if (!i.leaf) continue
    if (i.leaf.answerForm !== 'choice') out.push(i.leaf.answerExample)
    out.push(...i.leaf.alternatives)
    if (i.leaf.explanation) {
      out.push(i.leaf.explanation.reasoning, ...i.leaf.explanation.pitfalls, ...i.leaf.explanation.points.map((p) => p.text))
    }
  }
  if (c.review) {
    out.push(c.review.intent)
    if (c.review.review) out.push(c.review.review)
  }
  return out
}
