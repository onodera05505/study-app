import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { LEARNER, learningWorld, putTopic, type LearningWorld } from '../kit/learning'
import { withClock, withUuids } from '../kit/outside'
import { defineHandler, Unanswerable, type Answer, type ExampleLine, type Operation } from '../kit/protocol'
import { answerFrom, deviceWorld } from '../kit/tc'

const CASE_ID = '2025r07a-pm01'
const S1 = `${CASE_ID}-s1`
const S1A = `${CASE_ID}-s1-a`
const S2 = `${CASE_ID}-s2`
const ANSWERING_ID = '0b6f2d3a-8c41-4e7a-9a52-6d1e0f3b7c24'
const REVEALED_ID = '5a1d8e2c-3f47-4b90-a6c8-1e2f7d9b0c35'
const OTHERS_ID = '7e3c9a10-2b5d-4f86-8c01-9d4a6b2e5f73'
const OTHER_USER = { id: '3c7e1b90-4d25-4a86-9f03-b2e6d8a1c574', name: '佐藤 花子', role: 'MEMBER' }

const STARTED = 1766200000
const SAVED = 1766200300
const REVEALED = 1766201500
const S2_TEXT = '入力値に含まれるスクリプトを実行させないため'

const SEC = { id: 30, name: '情報セキュリティ', field: 'テクノロジ系', majorNo: 9, major: '技術要素', middleNo: 12, middle: 'セキュリティ' }

function putCase(w: LearningWorld) {
  putTopic(w.db, { id: 412, term: 'WAF', item: SEC, questions: 0 })
  w.db
    .prepare('INSERT INTO pm_cases (id, exam, exam_label, number, field, title, body, citation, modified) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
    .run(
      CASE_ID,
      '2025r07a',
      '令和7年度 秋期',
      1,
      'security',
      'Web アプリケーションのセキュリティ対策',
      '〔現状のシステム〕\n\nA 社は、会員向けの Web サイトを運営しており、Web サーバの前段に ［ a ］ を置いている（図1）。',
      '令和7年度 秋期 応用情報技術者試験 午後 問1',
      0,
    )
  w.db
    .prepare('INSERT INTO pm_case_figures (case_id, id, label, position, image, table_md, description) VALUES (?, ?, ?, ?, ?, ?, ?)')
    .run(CASE_ID, 'fig1', '図1', 1, '/figures/ap/pm/2025r07a-pm01-fig1.png', null, '利用者の端末から Web サーバと DB サーバへの経路を示す構成図')
  const item = w.db.prepare(
    'INSERT INTO pm_items (id, case_id, parent_id, level, label, position, prompt, answer_form, char_limit, choices_json, answer_example, answer_alts_json) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
  )
  item.run(S1, CASE_ID, null, 1, '設問1', 1, '本文中の a に入れる適切な字句を答えよ。', null, null, null, null, null)
  item.run(S1A, CASE_ID, S1, 2, 'a', 1, null, 'blank', null, null, 'WAF', '[]')
  item.run(S2, CASE_ID, null, 1, '設問2', 2, '下線①の対策の目的を 30 字以内で述べよ。', 'text', 30, null, '利用者のブラウザで不正なスクリプトが実行されることを防ぐため', JSON.stringify(['不正なスクリプトを利用者のブラウザで動かさないため']))
  w.db
    .prepare('INSERT INTO pm_explanations (item_id, where_to_read_json, reasoning, points_json, pitfalls_json) VALUES (?, ?, ?, ?, ?)')
    .run(
      S1A,
      JSON.stringify([{ heading: '現状のシステム' }, { figure: '図1' }]),
      '図1 の Web サーバの前段に置く機器を問うている。',
      JSON.stringify([{ id: 'p1', text: 'Web アプリケーションの前段で通信を検査する仕組みの名前' }]),
      JSON.stringify(['IDS は検知だけで遮断しない。']),
    )
  w.db.prepare('INSERT INTO pm_item_topics (item_id, topic_id, position) VALUES (?, ?, ?)').run(S1A, 412, 1)
  w.db
    .prepare('INSERT INTO pm_case_reviews (case_id, intent, review, source) VALUES (?, ?, ?, ?)')
    .run(CASE_ID, '情報セキュリティの基本的な対策の理解を問う。', '設問2 は対策と目的の対応が曖昧な答えが多かった。', '令和7年度 秋期 応用情報技術者試験 午後 問1 の出題趣旨と採点講評（要約）')
}

const learningOf = (line: ExampleLine) => (typeof line.request?.learning === 'string' ? (line.request.learning as string) : 'ap')

async function world(line: ExampleLine): Promise<LearningWorld> {
  const w = await learningWorld({}, learningOf(line))
  w.user(LEARNER.id, LEARNER.name)
  w.user(OTHER_USER.id, OTHER_USER.name)
  putCase(w)
  return w
}

async function call(w: LearningWorld, method: string, path: string, body?: unknown, as = LEARNER): Promise<Record<string, unknown>> {
  const res = await w.raw(method, path, as, body)
  const text = await res.text()
  if (res.status >= 300) throw new Unanswerable(`前提を作る ${method} ${path} が ${res.status}: ${text.slice(0, 160)}`)
  return JSON.parse(text) as Record<string, unknown>
}

async function startAs(w: LearningWorld, id: string, at: number, as = LEARNER): Promise<void> {
  const made = await withClock(at * 1000, () => withUuids([id], () => call(w, 'POST', `/api/pm/cases/${CASE_ID}/attempts`, {}, as)))
  if (made.id !== id) throw new Unanswerable(`前提の取り組みの ID を ${id} にそろえられない（作られた ID: ${String(made.id)}）`)
}

const saveAt = (w: LearningWorld, id: string, at: number, answers: unknown, as = LEARNER) =>
  withClock(at * 1000, () => call(w, 'PUT', `/api/pm/attempts/${id}/answers`, { answers }, as))

const revealAt = (w: LearningWorld, id: string, at: number, answers: unknown, as = LEARNER) =>
  withClock(at * 1000, () => call(w, 'POST', `/api/pm/attempts/${id}/reveal`, { answers }, as))

async function answering(w: LearningWorld, saved: boolean) {
  await startAs(w, ANSWERING_ID, STARTED)
  if (saved) await saveAt(w, ANSWERING_ID, SAVED, [{ itemId: S1A, text: 'WAF' }])
}

async function revealed(w: LearningWorld) {
  await startAs(w, REVEALED_ID, STARTED)
  await revealAt(w, REVEALED_ID, REVEALED, [
    { itemId: S1A, text: 'WAF' },
    { itemId: S2, text: S2_TEXT },
  ])
}

async function othersAttempt(w: LearningWorld) {
  await startAs(w, OTHERS_ID, STARTED, OTHER_USER)
}

const send = (w: LearningWorld, line: ExampleLine, at = REVEALED): Promise<Answer> => withClock(at * 1000, () => w.send(line, LEARNER, { omit: ['learning'] }))

const isOthers = (line: ExampleLine) => line.request?.id === OTHERS_ID
const pointsAt = (line: ExampleLine) => (line.request?.id === REVEALED_ID ? 'revealed' : line.request?.id === ANSWERING_ID ? 'answering' : 'none')

async function prepared(line: ExampleLine): Promise<LearningWorld> {
  const w = await world(line)
  if (learningOf(line) !== 'ap') return w
  if (isOthers(line)) await othersAttempt(w)
  else if (pointsAt(line) === 'revealed') await revealed(w)
  else if (pointsAt(line) === 'answering') await answering(w, line.operation === 'readPmAttempt')
  return w
}

const readPmCase: Operation = async (line) => send(await world(line), line)

const startPmAttempt: Operation = async (line) => {
  const w = await world(line)
  return line.case === 'ok' ? withUuids([ANSWERING_ID], () => send(w, line, STARTED)) : send(w, line, STARTED)
}

const readPmAttempt: Operation = async (line) => send(await prepared(line), line, SAVED + 100)

const savePmAnswers: Operation = async (line) => send(await prepared(line), line, SAVED)

const revealPmAnswers: Operation = async (line) => send(await prepared(line), line, REVEALED)

const recordPmSelfScores: Operation = async (line) => send(await prepared(line), line, 1766201800)

type DraftLib = { getPmDraft: (attemptId: string) => unknown; setPmDraft: (draft: unknown) => unknown }
const CLIENT_LIB = join(import.meta.dirname, '..', '..', '..', 'src', 'client', 'lib')
let generation = 0

async function draftLib(): Promise<DraftLib> {
  generation += 1
  const named = (file: string) => {
    const text = readFileSync(join(CLIENT_LIB, file), 'utf8')
    return /\bexport\b/.test(text) && /\bgetPmDraft\b/.test(text) && /\bsetPmDraft\b/.test(text)
  }
  for (const file of readdirSync(CLIENT_LIB).filter((f) => /\.tsx?$/.test(f)).sort().filter(named)) {
    const mod = (await import(`${pathToFileURL(join(CLIENT_LIB, file)).href}?pm=${generation}`)) as Partial<DraftLib>
    if (typeof mod.getPmDraft === 'function' && typeof mod.setPmDraft === 'function') return mod as DraftLib
  }
  throw new Unanswerable('src/client/lib/ に getPmDraft と setPmDraft を持つ export が無い')
}

const DRAFT = { attemptId: ANSWERING_ID, answers: [{ itemId: S1A, text: 'WAF' }], savedAt: 1766200400 }

const readPmDraft: Operation = async (line) => {
  const device = await deviceWorld()
  const lib = await draftLib()
  if (line.case !== 'none') await lib.setPmDraft(DRAFT)
  if (line.case === 'unavailable') device.blockReads()
  const attemptId = String(line.request?.attemptId ?? '')
  return answerFrom(async () => ({ draft: (await lib.getPmDraft(attemptId)) ?? null }))
}

const savePmDraft: Operation = async (line) => {
  const device = await deviceWorld()
  const lib = await draftLib()
  if (line.case === 'discarded') await lib.setPmDraft(DRAFT)
  if (line.case === 'unavailable') device.blockWrites()
  const request = line.request as { attemptId: string }
  return answerFrom(async () => {
    await lib.setPmDraft(line.request)
    return { draft: (await lib.getPmDraft(request.attemptId)) ?? null }
  })
}

export default defineHandler({
  uc: 'UC-046',
  ownProcess: true,
  operations: { readPmCase, startPmAttempt, readPmAttempt, savePmAnswers, revealPmAnswers, recordPmSelfScores, readPmDraft, savePmDraft },
})
