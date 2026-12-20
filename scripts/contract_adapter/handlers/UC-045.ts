import targets from '../../../src/shared/targets.json'
import { learningWorld, type LearningWorld } from '../kit/learning'
import { defineHandler, Unanswerable, type Answer, type ExampleLine, type Operation } from '../kit/protocol'

export const PM_LEARNER = { id: '8a0f1d62-3c47-4b10-9f85-d2e6a1c70b33', name: '山田 太郎', role: 'MEMBER' }

type PmField = { code: string; name: string; required: boolean }
type Registry = Record<string, { pm?: { fields?: PmField[] } }>

export async function pmWorldFor(line: ExampleLine): Promise<LearningWorld> {
  const learning = typeof line.request?.learning === 'string' ? line.request.learning : 'ap'
  const w = await learningWorld({}, learning)
  w.user(PM_LEARNER.id, PM_LEARNER.name)
  return w
}

export function sendPm(w: LearningWorld, line: ExampleLine): Promise<Answer> {
  return w.send(line, PM_LEARNER, { omit: ['learning'] })
}

export type PmCaseRow = { id: string; field: string; examLabel: string; title: string; citation: string; modified?: boolean }

export function putPmCase(w: LearningWorld, c: PmCaseRow): void {
  const exam = c.id.split('-')[0]
  const number = Number(c.id.slice(-2))
  w.db
    .prepare('INSERT INTO pm_cases (id, exam, exam_label, number, field, title, body, citation, modified) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
    .run(c.id, exam, c.examLabel, number, c.field, c.title, '〔現状のシステム〕\n\nA 社は、Web サーバの前段に ［ a ］ を置いている。', c.citation, c.modified ? 1 : 0)
  const item = w.db.prepare(
    'INSERT INTO pm_items (id, case_id, parent_id, level, label, position, prompt, answer_form, char_limit, choices_json, answer_example, answer_alts_json) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
  )
  item.run(`${c.id}-s1`, c.id, null, 1, '設問1', 1, '本文中の a に入れる適切な字句を答えよ。', null, null, null, null, null)
  item.run(`${c.id}-s1-a`, c.id, `${c.id}-s1`, 2, 'a', 1, null, 'blank', null, null, 'WAF', '[]')
  item.run(`${c.id}-s2`, c.id, null, 1, '設問2', 2, '下線①の対策の目的を 30 字以内で述べよ。', 'text', 30, null, '利用者のブラウザで不正なスクリプトが実行されることを防ぐため', '[]')
}

export type PmAttemptRow = {
  id: string
  caseId: string
  status: 'answering' | 'revealed' | 'scored'
  startedAt: number
  savedAt?: number | null
  revealedAt?: number | null
  scoredAt?: number | null
  scores?: [number, number]
  userId?: string
}

export function putPmAttempt(w: LearningWorld, a: PmAttemptRow): void {
  w.db
    .prepare('INSERT INTO pm_attempts (id, user_id, case_id, status, started_at, saved_at, revealed_at, scored_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
    .run(a.id, a.userId ?? PM_LEARNER.id, a.caseId, a.status, a.startedAt, a.savedAt ?? null, a.revealedAt ?? null, a.scoredAt ?? null)
  const shown = a.status !== 'answering'
  ;[`${a.caseId}-s1-a`, `${a.caseId}-s2`].forEach((itemId, i) => {
    w.db
      .prepare(
        'INSERT INTO pm_attempt_answers (attempt_id, item_id, answer_text, answer_example, answer_alts_json, points_json, self_score, points_checked_json) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
      )
      .run(
        a.id,
        itemId,
        i === 0 ? 'WAF' : '入力値に含まれるスクリプトを実行させないため',
        shown ? (i === 0 ? 'WAF' : '利用者のブラウザで不正なスクリプトが実行されることを防ぐため') : null,
        shown ? '[]' : null,
        shown ? JSON.stringify([{ id: 'p1', text: '観点' }]) : null,
        a.status === 'scored' ? (a.scores ?? [2, 2])[i] : null,
        a.status === 'scored' ? '[]' : null,
      )
  })
}

function withRegistryFields<T>(learning: string, codes: string[], run: () => Promise<T>): Promise<T> {
  const fields = (targets as unknown as Registry)[learning]?.pm?.fields
  if (!fields) throw new Unanswerable(`登録簿の ${learning} に午後の分野が無い`)
  const saved = fields.slice()
  const chosen = codes.map((code) => {
    const f = saved.find((x) => x.code === code)
    if (!f) throw new Unanswerable(`登録簿の ${learning} の午後の分野に ${code} が無い`)
    return f
  })
  fields.splice(0, fields.length, ...chosen)
  return run().finally(() => {
    fields.splice(0, fields.length, ...saved)
  })
}

const SECURITY_NEW: PmCaseRow = {
  id: '2025r07a-pm01',
  field: 'security',
  examLabel: '令和7年度 秋期',
  title: 'Web アプリケーションのセキュリティ対策',
  citation: '令和7年度 秋期 応用情報技術者試験 午後 問1',
}
const SECURITY_OLD: PmCaseRow = {
  id: '2025r07h-pm01',
  field: 'security',
  examLabel: '令和7年度 春期',
  title: 'マルウェア感染への対応',
  citation: '令和7年度 春期 応用情報技術者試験 午後 問1',
  modified: true,
}

const listPmFields: Operation = async (line) => {
  const w = await pmWorldFor(line)
  if (line.case !== 'ok') return sendPm(w, line)
  putPmCase(w, SECURITY_NEW)
  putPmCase(w, SECURITY_OLD)
  putPmCase(w, { id: '2024r06a-pm01', field: 'security', examLabel: '令和6年度 秋期', title: '認証の強化', citation: '令和6年度 秋期 応用情報技術者試験 午後 問1' })
  putPmAttempt(w, { id: '5a1d8e2c-3f47-4b90-a6c8-1e2f7d9b0c35', caseId: SECURITY_NEW.id, status: 'scored', startedAt: 1766200000, savedAt: 1766201500, revealedAt: 1766201500, scoredAt: 1766201800, scores: [2, 0] })
  return withRegistryFields('ap', ['security', 'strategy'], () => sendPm(w, line))
}

const readPmFieldGuide: Operation = async (line) => {
  const w = await pmWorldFor(line)
  if (line.case === 'ok') {
    w.db
      .prepare('INSERT INTO pm_guides (field, overview, body) VALUES (?, ?, ?)')
      .run('security', '情報セキュリティの事例は、攻撃の筋道と対策の対応を本文から拾う問題です。', '### 読み方\n\n設問を先に読み、〔〕の見出しごとに本文を読む。')
    putPmCase(w, SECURITY_OLD)
    putPmCase(w, SECURITY_NEW)
    putPmAttempt(w, { id: '5a1d8e2c-3f47-4b90-a6c8-1e2f7d9b0c35', caseId: SECURITY_NEW.id, status: 'scored', startedAt: 1766200000, savedAt: 1766201500, revealedAt: 1766201500, scoredAt: 1766201800 })
  }
  if (line.case === 'okNoGuide') {
    putPmCase(w, { id: '2025r07a-pm05', field: 'network', examLabel: '令和7年度 秋期', title: '社内ネットワークの再構築', citation: '令和7年度 秋期 応用情報技術者試験 午後 問5' })
  }
  if (line.case === 'okNoCases') {
    putPmCase(w, SECURITY_NEW)
  }
  return sendPm(w, line)
}

export default defineHandler({
  uc: 'UC-045',
  operations: { listPmFields, readPmFieldGuide },
})
