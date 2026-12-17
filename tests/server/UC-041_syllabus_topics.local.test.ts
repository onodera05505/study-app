import { cpSync, existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterAll, describe, expect, it, vi } from 'vitest'
import { ROOT, crashed, extractedQ, removeTemps, shadow41, type Run, type Shadow41 } from './UC-041_fixture.local'

vi.setConfig({ testTimeout: 240_000 })
afterAll(removeTemps)

type Topic = {
  id: number
  term: string
  match_key?: string
  syllabus_item: number
  is_new: boolean
  question_count: number
  questions: { exam: string; number: number }[]
  [key: string]: unknown
}
type Row = { term: string; syllabus_item: number; related_terms: string[] }

const DATA = 'data/ip'
const UNLISTED = 'data/fe'
const TOPICS = `${DATA}/topics.json`
const IDS = `${DATA}/topic_ids.json`
const LIST = `${DATA}/syllabus_topics.json`
const ALIASES = `${DATA}/topic_aliases.json`

const ok = (r: Run) => {
  expect(crashed(r), r.out.slice(-800)).toBe(false)
  expect(r.code, r.out.slice(-800)).toBe(0)
}
const json = (s: Shadow41, rel: string) => JSON.parse(s.read(rel) ?? 'null')
const topicsOf = (s: Shadow41) => (json(s, TOPICS)?.topics ?? []) as Topic[]
const byTerm = (s: Shadow41, term: string) => topicsOf(s).find((t) => t.term === term)

function pastRound(s: Shadow41): void {
  s.json(`${DATA}/syllabus.json`, {
    version: 'x',
    items: [
      { number: 1, name: '経営・組織論', field: 'ストラテジ系', major_no: 1, major: '企業と法務', middle_no: 1, middle: '企業活動', terms: ['株主総会'] },
      { number: 2, name: '離散数学', field: 'テクノロジ系', major_no: 7, major: '基礎理論', middle_no: 10, middle: '基礎理論', terms: ['集合'] },
    ],
  })
  s.json(`${DATA}/exam_labels.json`, { '2024r06': '令和6年度' })
  s.json(`${DATA}/answer_keys.json`, { '2024r06': { 1: 'ア', 2: 'イ' } })
  s.json(`${DATA}/questions/2024r06.json`, { exam: '2024r06', question_count: 2, questions: [1, 2].map((n) => extractedQ(n, 1)) })
  const c = (n: number, item: number, term: string) => ({ number: n, syllabus_item: item, topic_term: term, topic_is_new: false, related_terms: [], confidence: 'high', notes: null })
  s.json(`${DATA}/classified/2024r06/batch_01.json`, { exam: '2024r06', range: '1-2', classifications: [c(1, 1, '株主総会'), c(2, 2, '集合')] })
}

const list = (s: Shadow41, rows: Row[]) => s.json(LIST, rows)
const row = (term: string, syllabus_item: number, related_terms: string[] = []): Row => ({ term, syllabus_item, related_terms })
const build = (s: Shadow41) => s.run('build_topics.py', ['--data', DATA])

function toolError(r: Run): { code: string; reason: string } | null {
  const parse = (t: string) => {
    try {
      return JSON.parse(t)
    } catch {
      return null
    }
  }
  const lines = r.stdout.split('\n').filter((l) => l.trim() !== '')
  const body = parse(r.stdout) ?? parse(lines[lines.length - 1] ?? '')
  return body?.error ?? null
}

const PREVIOUS_TOPICS = `${JSON.stringify({ topic_count: 2, question_count: 2, exams: 1, topics: [{ id: 3, term: '株主総会' }, { id: 5, term: '集合' }] }, null, 1)}\n`
const PREVIOUS_IDS = `${JSON.stringify({ 株主総会: 3, 集合: 5 }, null, 1)}\n`

async function refused(rows: Row[], aliases?: Record<string, string>) {
  const s = shadow41()
  pastRound(s)
  if (aliases) s.json(ALIASES, aliases)
  s.write(TOPICS, PREVIOUS_TOPICS)
  s.write(IDS, PREVIOUS_IDS)
  list(s, rows)
  const r = await build(s)
  expect(crashed(r), `名前の無い例外で止まった: ${r.out.slice(-600)}`).toBe(false)
  expect(r.code, r.out.slice(-600)).toBe(1)
  const error = toolError(r)
  expect(error, `標準出力に断りの名前が無い: ${r.stdout.slice(-600)}`).not.toBeNull()
  const reason = String(error?.reason ?? '').trim()
  expect(error?.code).toBe('INVALID_INPUT')
  expect(reason.length, '理由が空').toBeGreaterThan(0)
  expect(reason.includes('\n'), `理由が 1 行でない: ${reason}`).toBe(false)
  expect(s.read(TOPICS), '論点の一覧が書き換わった').toBe(PREVIOUS_TOPICS)
  expect(s.read(IDS), '固定した論点の ID が書き換わった').toBe(PREVIOUS_IDS)
  return reason
}

describe('UC-041 シラバスを補う論点を、出題頻度 0 の論点として論点の一覧に足す', () => {
  describe('一覧の論点のうち過去問から組んだ論点と重ならない物を、同じ形・固定した ID で足す（REQ-686）', () => {
    // @covers REQ-686#added-as-zero-frequency
    it('過去問から組んだ論点と名前が重ならない行を、その行の小項目に属し、紐づく過去問が空・出題頻度 0・新しい論点の印が偽の、同じ項目を持つ論点として書き出す', async () => {
      const s = shadow41()
      pastRound(s)
      list(s, [row('グラフ理論', 2, ['オイラー路'])])
      ok(await build(s))
      const past = byTerm(s, '集合')
      const added = byTerm(s, 'グラフ理論')
      expect(past, '過去問から組んだ論点が無い').toBeDefined()
      expect(added, 'シラバスを補う論点が論点の一覧に無い').toBeDefined()
      expect(Object.keys(added ?? {}).sort(), '過去問から組んだ論点と項目が違う').toEqual(Object.keys(past ?? {}).sort())
      expect(added?.syllabus_item).toBe(2)
      for (const key of ['syllabus_item_name', 'field', 'major', 'middle'].filter((k) => k in (past ?? {}))) {
        expect(added?.[key], `小項目に属する ${key} が違う`).toEqual(past?.[key])
      }
      expect(added?.questions).toEqual([])
      expect(added?.question_count).toBe(0)
      expect(added?.is_new).toBe(false)
      expect(typeof added?.id).toBe('number')
    })

    // @covers REQ-686#same-name-as-past-topic-not-added
    it('過去問から組んだ論点と同じ名前の行と、別名をそろえると同じ名前になる行は足さず、過去問から組んだ論点がそのままの ID と紐づく過去問で残る', async () => {
      const s = shadow41()
      pastRound(s)
      s.json(ALIASES, { 集合論: '集合' })
      ok(await build(s))
      const before = topicsOf(s)
      const idsBefore = json(s, IDS)
      expect(before.map((t) => t.term).sort()).toEqual(['株主総会', '集合'])
      list(s, [row('株主総会', 1), row('集合論', 2)])
      ok(await build(s))
      expect(topicsOf(s), '過去問から組んだ論点が変わったか、重なる行が足された').toEqual(before)
      expect(json(s, IDS)).toEqual(idsBefore)
    })

    // @covers REQ-686#ids-fixed
    it('固定した ID の無い名前の行には固定した ID の最大の次から順に ID を振って固定し、同じ入力で作り直しても同じ ID になる', async () => {
      const s = shadow41()
      pastRound(s)
      s.json(IDS, { 株主総会: 3, 集合: 5, 経営理念: 7 })
      list(s, [row('経営理念', 1), row('内部統制', 1), row('損益分岐点', 1)])
      ok(await build(s))
      const idOf = (term: string) => byTerm(s, term)?.id
      expect(idOf('株主総会')).toBe(3)
      expect(idOf('集合')).toBe(5)
      expect(idOf('経営理念'), '固定した ID を持つ名前の ID が違う').toBe(7)
      expect([idOf('内部統制'), idOf('損益分岐点')].sort(), '固定した ID の最大の次から振っていない').toEqual([8, 9])
      const ids = json(s, IDS) as Record<string, number>
      for (const term of ['内部統制', '損益分岐点']) {
        const t = byTerm(s, term)
        expect(ids[t?.match_key ?? term], `${term} の ID が固定されていない`).toBe(t?.id)
      }
      const first = topicsOf(s).map((t) => [t.term, t.id])
      ok(await build(s))
      expect(topicsOf(s).map((t) => [t.term, t.id]), '作り直すと ID が変わった').toEqual(first)
      expect(json(s, IDS)).toEqual(ids)
    })

    // @covers REQ-686#no-list-same-as-before
    it('一覧を置かない学びでは、論点の一覧と固定した ID が一覧の無かった頃の書き出しと同じになる', async () => {
      const s = shadow41()
      for (const rel of ['syllabus.json', 'syllabus_index.json', 'exam_labels.json', 'answer_keys.json', 'questions', 'classified', 'topic_aliases.json', 'topic_ids.json']) {
        const from = join(ROOT, UNLISTED, rel)
        if (existsSync(from)) cpSync(from, s.path(`${UNLISTED}/${rel}`), { recursive: true })
      }
      expect(existsSync(join(ROOT, UNLISTED, 'syllabus_topics.json')), 'この学びには一覧を置かない前提').toBe(false)
      ok(await s.run('build_topics.py', ['--data', UNLISTED]))
      expect(s.read(`${UNLISTED}/syllabus_topics.json`)).toBeNull()
      expect(json(s, `${UNLISTED}/topics.json`)).toEqual(JSON.parse(readFileSync(join(ROOT, UNLISTED, 'topics.json'), 'utf8')))
      expect(json(s, `${UNLISTED}/topic_ids.json`)).toEqual(JSON.parse(readFileSync(join(ROOT, UNLISTED, 'topic_ids.json'), 'utf8')))
    })
  })

  describe('一覧の行が決まりに合わなければ、その行を名指して失敗で終え、論点の一覧と固定した ID を書き換えない（REQ-687）', () => {
    // @covers REQ-687#unknown-syllabus-item
    it('分類の受け皿に無い小項目の番号の行があれば、その行を名指して失敗で終え、論点の一覧と固定した ID が前のまま残る', async () => {
      const reason = await refused([row('経営理念', 1), row('内部統制', 99)])
      expect(reason.includes('99') || reason.includes('内部統制'), `行を名指していない: ${reason}`).toBe(true)
    })

    // @covers REQ-687#blank-term
    it('論点名が空の行があれば、失敗で終え、論点の一覧と固定した ID が前のまま残る', async () => {
      await refused([row('経営理念', 1), row('', 2)])
    })

    // @covers REQ-687#duplicate-term
    it('一覧の中で名前が同じ 2 行があれば、その名前を名指して失敗で終え、論点の一覧と固定した ID が前のまま残る', async () => {
      const reason = await refused([row('経営理念', 1), row('経営理念', 1)])
      expect(reason.includes('経営理念'), `行を名指していない: ${reason}`).toBe(true)
    })

    // @covers REQ-687#duplicate-term
    it('一覧の中で別名をそろえると同じ名前になる 2 行があれば、失敗で終え、論点の一覧と固定した ID が前のまま残る', async () => {
      const reason = await refused([row('企業理念', 1), row('経営理念', 1)], { 企業理念: '経営理念' })
      expect(reason.includes('経営理念') || reason.includes('企業理念'), `行を名指していない: ${reason}`).toBe(true)
    })
  })
})
