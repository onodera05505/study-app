import { readFileSync } from 'node:fs'
import type { DatabaseSync } from 'node:sqlite'
import { fileURLToPath } from 'node:url'
import { afterEach, describe, expect, it } from 'vitest'
import app from '../../src/server/index'
import type { Bindings } from '../../src/server/lib/db'
import { issueToken } from '../../src/server/lib/auth'
import { ME, SECRET, envOf, getOk, migrated, type Json } from './UC-002_sqlite_fixture'

const ROOT = new URL('../../', import.meta.url)

type SyllabusItem = {
  number: number
  name: string
  field: string
  major_no: number
  major: string
  middle_no: number
  middle: string
}

function syllabusOf(key: string): SyllabusItem[] {
  const raw = JSON.parse(readFileSync(fileURLToPath(new URL(`data/${key}/syllabus.json`, ROOT)), 'utf8'))
  return raw.items as SyllabusItem[]
}

type Topic = { id: number; term: string; item: number; questions: number }
type Plan = { middleNo: number; groups: number[][] }
type World = { topics: Topic[]; plans?: Plan[]; expected: number[] }

const opened: DatabaseSync[] = []
afterEach(() => {
  for (const db of opened.splice(0)) db.close()
})

function unitsOf(items: SyllabusItem[]) {
  const middles = [...new Set(items.map((i) => i.middle_no))].sort((a, b) => a - b)
  const fieldOf = (m: number) => items.find((i) => i.middle_no === m)!.field
  const itemsOf = (m: number) => items.filter((i) => i.middle_no === m).map((i) => i.number).sort((a, b) => a - b)
  const first = middles[0]
  const last = middles[middles.length - 1]
  const mid = middles.find((m) => fieldOf(m) !== fieldOf(first) && fieldOf(m) !== fieldOf(last))
  const multi = middles.find((m) => itemsOf(m).length >= 2)
  expect(mid, '仕込み: 先頭と最後の単元のどちらとも分野が違う単元が無い（検査が空振りになる）').toBeDefined()
  expect(fieldOf(first), '仕込み: 先頭と最後の単元の分野が同じ（検査が空振りになる）').not.toBe(fieldOf(last))
  expect(multi, '仕込み: 小項目を 2 つ以上持つ単元が無い').toBeDefined()
  return { first, mid: mid!, last, multi: multi!, itemsOf, fieldOf }
}

let questionNo = 0

function insertTopic(db: DatabaseSync, t: Topic) {
  db.prepare(
    'INSERT INTO topics (id, term, syllabus_item_id, is_new, explanation, detail, question_count) VALUES (?, ?, ?, 0, ?, NULL, ?)',
  ).run(t.id, t.term, t.item, `${t.term} の短い説明です。`, t.questions)
  for (let q = 0; q < t.questions; q++) {
    questionNo++
    const qid = `2024r06-q${questionNo}`
    db.prepare(
      'INSERT INTO past_questions (id, exam, exam_label, number, text, choices, answer, has_figure, figure_description, citation, modified, figure_image, content_key) VALUES (?, ?, ?, ?, ?, ?, ?, 0, NULL, ?, 0, NULL, ?)',
    ).run(
      qid,
      '2024r06',
      '令和6年度',
      questionNo,
      `問${questionNo} の本文`,
      JSON.stringify({ ア: 'a', イ: 'b', ウ: 'c', エ: 'd' }),
      'ア',
      `令和6年度 問${questionNo}`,
      `ck-${questionNo}`,
    )
    db.prepare('INSERT INTO topic_questions (topic_id, question_id, is_primary) VALUES (?, ?, 1)').run(t.id, qid)
  }
}

function insertPlan(db: DatabaseSync, plan: Plan) {
  db.prepare('INSERT INTO unit_plans (middle_no, overview) VALUES (?, ?)').run(plan.middleNo, `単元 ${plan.middleNo} の全体像の文です。`)
  const groups = plan.groups.map((topics, i) => ({ no: i + 1, topics })).reverse()
  for (const g of groups) {
    db.prepare('INSERT INTO unit_groups (middle_no, group_no, name, description) VALUES (?, ?, ?, ?)').run(
      plan.middleNo,
      g.no,
      `まとまり${g.no}`,
      `まとまり${g.no}の説明です。`,
    )
    const placed = g.topics.map((topicId, i) => ({ topicId, position: i + 1 })).reverse()
    for (const p of placed) {
      db.prepare('INSERT INTO unit_group_topics (topic_id, middle_no, group_no, position) VALUES (?, ?, ?, ?)').run(
        p.topicId,
        plan.middleNo,
        g.no,
        p.position,
      )
    }
  }
}

function setup(key: string, build: (u: ReturnType<typeof unitsOf>) => World): { env: Bindings } & World {
  const db = migrated()
  opened.push(db)
  questionNo = 0
  const items = syllabusOf(key)
  db.prepare('INSERT INTO users (id, email, name, password_hash, role) VALUES (?, ?, ?, ?, ?)').run(
    ME.id,
    `${ME.id}@example.com`,
    ME.name,
    '-',
    ME.role,
  )
  for (const i of items) {
    db.prepare(
      'INSERT INTO syllabus_items (id, name, field, major_no, major, middle_no, middle) VALUES (?, ?, ?, ?, ?, ?, ?)',
    ).run(i.number, i.name, i.field, i.major_no, i.major, i.middle_no, i.middle)
  }
  const world = build(unitsOf(items))
  for (const t of world.topics) insertTopic(db, t)
  for (const p of world.plans ?? []) insertPlan(db, p)
  return { env: envOf(db, key), ...world }
}

async function recordUnderstood(env: Bindings, topicId: number) {
  const token = await issueToken(SECRET, ME)
  const res = await app.request(
    `/api/topics/${topicId}/progress`,
    {
      method: 'PUT',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ status: 3 }),
    },
    env,
  )
  expect(res.status, `論点 ${topicId} を理解にできない: ${await res.clone().text()}`).toBe(200)
}

const recommendedIds = async (env: Bindings) =>
  ((await getOk(env, '/api/topics?sort=recommended')).topics as Json[]).map((t) => t.id as number)
const nextTopicsOf = async (env: Bindings) => (await getOk(env, '/api/me')).nextTopics as Json[]
const nextIds = async (env: Bindings) => (await nextTopicsOf(env)).map((t) => t.id as number)

const acrossUnits = (u: ReturnType<typeof unitsOf>): World => ({
  topics: [
    { id: 902, term: 'い真ん中の単元の論点', item: u.itemsOf(u.mid)[0], questions: 4 },
    { id: 901, term: 'あ最後の単元の論点', item: u.itemsOf(u.last)[0], questions: 9 },
    { id: 904, term: 'う先頭の単元の過去問の無い論点', item: u.itemsOf(u.first)[0], questions: 0 },
    { id: 903, term: 'ん先頭の単元の論点', item: u.itemsOf(u.first)[0], questions: 1 },
  ],
  expected: [903, 904, 902, 901],
})

const structuredUnit = (u: ReturnType<typeof unitsOf>): World => {
  const [i1, i2] = u.itemsOf(u.multi)
  return {
    topics: [
      { id: 821, term: 'い前半の小項目の過去問の無い論点', item: i1, questions: 0 },
      { id: 822, term: 'う前半の小項目の頻度の高い論点', item: i1, questions: 9 },
      { id: 823, term: 'え後半の小項目の論点', item: i2, questions: 2 },
      { id: 824, term: 'あ後半の小項目の頻度の低い論点', item: i2, questions: 1 },
    ],
    plans: [{ middleNo: u.multi, groups: [[823, 821], [824, 822]] }],
    expected: [823, 821, 824, 822],
  }
}

const unstructuredUnit = (u: ReturnType<typeof unitsOf>): World => {
  const [i1, i2] = u.itemsOf(u.multi)
  return {
    topics: [
      { id: 701, term: 'か後ろの小項目の頻度の高い論点', item: i2, questions: 9 },
      { id: 705, term: 'い過去問の無い論点', item: i1, questions: 0 },
      { id: 712, term: 'あ同じ頻度の ID の大きい論点', item: i1, questions: 2 },
      { id: 711, term: 'う同じ頻度の ID の小さい論点', item: i1, questions: 2 },
      { id: 731, term: 'お前の小項目の頻度の高い論点', item: i1, questions: 5 },
    ],
    expected: [731, 711, 712, 705, 701],
  }
}

const withoutQuestionsInFirstUnit = (u: ReturnType<typeof unitsOf>): World => {
  const i1 = u.itemsOf(u.first)[0]
  return {
    topics: [
      { id: 843, term: 'あ最後の単元の頻度の高い論点', item: u.itemsOf(u.last)[0], questions: 9 },
      { id: 842, term: 'い先頭の単元の 3 番目の論点', item: i1, questions: 1 },
      { id: 841, term: 'ん先頭の単元の 1 番目の論点', item: i1, questions: 3 },
      { id: 840, term: 'う先頭の単元の過去問の無い論点', item: i1, questions: 0 },
    ],
    plans: [{ middleNo: u.first, groups: [[841, 840, 842]] }],
    expected: [841, 840, 842, 843],
  }
}

const KEYS = ['ip', 'ap'] as const

describe('おすすめ順の一覧の学ぶ順（GET /api/topics?sort=recommended。UC-003）', () => {
  // @covers REQ-042#by-unit-number
  it('ip と ap のどちらでも、単元が違う論点は出題頻度と分野によらず単元の番号の順に並ぶ（理解にした塊の中でも）', async () => {
    for (const key of KEYS) {
      const { env, topics, expected } = setup(key, acrossUnits)
      expect(await recommendedIds(env), `単元の番号の順に並んでいない（${key}）`).toEqual(expected)
      for (const t of topics) await recordUnderstood(env, t.id)
      expect(await recommendedIds(env), `理解にした塊の中で単元の番号の順に並んでいない（${key}）`).toEqual(expected)
    }
  })

  // @covers REQ-042#structured-unit-learning-order
  it('ip と ap のどちらでも、単元の構成を持つ単元の論点は、まとまりの順、まとまりの中の順に並ぶ（理解にした塊の中でも）', async () => {
    for (const key of KEYS) {
      const { env, topics, expected } = setup(key, structuredUnit)
      expect(await recommendedIds(env), `単元の構成の学ぶ順に並んでいない（${key}）`).toEqual(expected)
      for (const t of topics) await recordUnderstood(env, t.id)
      expect(await recommendedIds(env), `理解にした塊の中で単元の構成の学ぶ順に並んでいない（${key}）`).toEqual(expected)
    }
  })

  // @covers REQ-042#unstructured-unit-order
  it('ip と ap のどちらでも、単元の構成を持たない単元の論点は、小項目の順、出題頻度の降順、ID の順に並ぶ（理解にした塊の中でも）', async () => {
    for (const key of KEYS) {
      const { env, topics, expected } = setup(key, unstructuredUnit)
      expect(await recommendedIds(env), `小項目・出題頻度・ID の順に並んでいない（${key}）`).toEqual(expected)
      for (const t of topics) await recordUnderstood(env, t.id)
      expect(await recommendedIds(env), `理解にした塊の中で小項目・出題頻度・ID の順に並んでいない（${key}）`).toEqual(expected)
    }
  })
})

describe('次に学ぶの候補の学ぶ順（GET /api/me。UC-003）', () => {
  // @covers REQ-043#includes-topics-without-questions
  it('ip と ap のどちらでも、紐づく過去問が 0 件の論点も、学ぶ順の位置に候補として入る', async () => {
    for (const key of KEYS) {
      const { env, expected } = setup(key, withoutQuestionsInFirstUnit)
      const next = await nextTopicsOf(env)
      const zero = next.find((t) => t.id === 840)
      expect(zero, `過去問の無い論点が候補に入っていない（${key}）`).toBeDefined()
      expect(zero!.questionCount, `過去問の無い論点の出題頻度が 0 でない（${key}）`).toBe(0)
      expect(next.map((t) => t.id), `過去問の無い論点が学ぶ順の位置にない（${key}）`).toEqual(expected)
    }
  })

  // @covers REQ-043#by-unit-number
  it('ip と ap のどちらでも、単元が違う候補は出題頻度と分野によらず単元の番号の順に並ぶ', async () => {
    for (const key of KEYS) {
      const { env, expected } = setup(key, acrossUnits)
      expect(await nextIds(env), `単元の番号の順に並んでいない（${key}）`).toEqual(expected)
    }
  })

  // @covers REQ-043#structured-unit-learning-order
  it('ip と ap のどちらでも、単元の構成を持つ単元の候補は、まとまりの順、まとまりの中の順に並ぶ', async () => {
    for (const key of KEYS) {
      const { env, expected } = setup(key, structuredUnit)
      expect(await nextIds(env), `単元の構成の学ぶ順に並んでいない（${key}）`).toEqual(expected)
    }
  })

  // @covers REQ-043#unstructured-unit-order
  it('ip と ap のどちらでも、単元の構成を持たない単元の候補は、小項目の順、出題頻度の降順、ID の順に並ぶ', async () => {
    for (const key of KEYS) {
      const { env, expected } = setup(key, unstructuredUnit)
      expect(await nextIds(env), `小項目・出題頻度・ID の順に並んでいない（${key}）`).toEqual(expected)
    }
  })
})
