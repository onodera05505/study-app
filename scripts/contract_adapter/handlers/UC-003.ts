import { LEARNER, learningWorld, putItem, putProgress, putSession, putTopic, type Item, type LearningWorld } from '../kit/learning'
import { withClock } from '../kit/outside'
import { defineHandler, type Operation } from '../kit/protocol'

const CRYPTO: Item = { id: 3, name: '暗号技術', field: 'テクノロジ系', majorNo: 3, major: '技術要素', middleNo: 12, middle: 'セキュリティ' }
const MEASURES: Item = { id: 5, name: '情報セキュリティ対策', field: 'テクノロジ系', majorNo: 3, major: '技術要素', middleNo: 12, middle: 'セキュリティ' }
const OS: Item = { id: 1, name: 'オペレーティングシステム', field: 'テクノロジ系', majorNo: 2, major: 'コンピュータシステム', middleNo: 7, middle: 'ソフトウェア' }
const TODAY_NOON_JST = Date.UTC(2026, 9, 1, 3, 0, 0)
const DAY = 86_400_000

const recordUnderstanding: Operation = async (line) => {
  const w = await learningWorld()
  w.user(LEARNER.id, LEARNER.name)
  putTopic(w.db, { id: 418, term: '公開鍵暗号方式', item: CRYPTO, questions: 9 })
  return w.send(line, LEARNER)
}

const dayOf = (daysBefore: number) => new Date(TODAY_NOON_JST - daysBefore * DAY + 9 * 3_600_000).toISOString().slice(0, 10)

function visits(w: LearningWorld, streak: number, scattered: number, longest: number) {
  const days: number[] = []
  for (let i = 0; i < streak; i++) days.push(i)
  let next = streak + 1
  for (let i = 0; i < scattered; i++, next += 2) days.push(next)
  next += 1
  for (let i = 0; i < longest; i++) days.push(next + i)
  const put = w.db.prepare('INSERT INTO daily_visits (user_id, day) VALUES (?, ?)')
  for (const d of days) put.run(LEARNER.id, dayOf(d))
}

function quietTopics(w: LearningWorld, firstId: number, count: number, status: number | null, item: Item = CRYPTO) {
  for (let i = 0; i < count; i++) {
    putTopic(w.db, { id: firstId + i, term: `論点${firstId + i}`, item, questions: 0 })
    if (status !== null) putProgress(w.db, LEARNER.id, firstId + i, status)
  }
}

function plan12(w: LearningWorld, groups: number[][]) {
  w.db.prepare('INSERT INTO unit_plans (middle_no, overview) VALUES (12, ?)').run('情報を守る考え方と、それを支える暗号・認証の仕組みを学ぶ。')
  groups.forEach((topics, g) => {
    w.db.prepare('INSERT INTO unit_groups (middle_no, group_no, name, description) VALUES (12, ?, ?, ?)').run(g + 1, `まとまり${g + 1}`, `まとまり${g + 1}の説明。`)
    topics.forEach((topic, i) =>
      w.db.prepare('INSERT INTO unit_group_topics (topic_id, middle_no, group_no, position) VALUES (?, 12, ?, ?)').run(topic, g + 1, i + 1),
    )
  })
}

const getHomeSummary: Operation = async (line) => {
  const w = await learningWorld()
  w.user(LEARNER.id, LEARNER.name)
  putItem(w.db, CRYPTO)
  if (line.case === 'ok') {
    putTopic(w.db, { id: 418, term: '公開鍵暗号方式', item: CRYPTO, questions: 9 })
    putTopic(w.db, { id: 419, term: '共通鍵暗号方式', item: CRYPTO, questions: 7 })
    putTopic(w.db, { id: 433, term: 'SQL インジェクション', item: MEASURES, questions: 1 })
    plan12(w, [[419, 418], [433]])
    putProgress(w.db, LEARNER.id, 418, 2)
    quietTopics(w, 1000, 532 - 3, 3, OS)
    putSession(w.db, {
      id: '6b2c91f4-10ad-4e7b-8d53-0c7f9a4e2b18',
      userId: LEARNER.id,
      kind: 'drill',
      status: 'completed',
      scopeLabel: '論点: 公開鍵暗号方式',
      questionCount: 9,
      correctCount: 7,
      startedAt: 1759276000,
      finishedAt: 1759276800,
    })
    visits(w, 4, 22, 11)
  }
  if (line.case === 'okNoNextTopics') {
    quietTopics(w, 1000, 532, 3)
    visits(w, 1, 26, 11)
  }
  return withClock(TODAY_NOON_JST, () => w.send(line, LEARNER))
}

export default defineHandler({
  uc: 'UC-003',
  operations: { recordUnderstanding, getHomeSummary },
})
