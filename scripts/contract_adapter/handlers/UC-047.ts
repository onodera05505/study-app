import { defineHandler, type Operation } from '../kit/protocol'
import { pmWorldFor, putPmAttempt, putPmCase, sendPm } from './UC-045'

const CASE = {
  id: '2025r07a-pm01',
  field: 'security',
  examLabel: '令和7年度 秋期',
  title: 'Web アプリケーションのセキュリティ対策',
  citation: '令和7年度 秋期 応用情報技術者試験 午後 問1',
}

const SCORED = {
  id: '5a1d8e2c-3f47-4b90-a6c8-1e2f7d9b0c35',
  caseId: CASE.id,
  status: 'scored' as const,
  startedAt: 1766200000,
  savedAt: 1766201500,
  revealedAt: 1766201500,
  scoredAt: 1766201800,
  scores: [2, 1] as [number, number],
}
const ANSWERING = { id: '0b6f2d3a-8c41-4e7a-9a52-6d1e0f3b7c24', caseId: CASE.id, status: 'answering' as const, startedAt: 1766100000 }

const listPmAttempts: Operation = async (line) => {
  const w = await pmWorldFor(line)
  putPmCase(w, CASE)
  if (line.case === 'ok') {
    putPmAttempt(w, SCORED)
    putPmAttempt(w, ANSWERING)
  }
  if (line.case === 'okAll') putPmAttempt(w, SCORED)
  return sendPm(w, line)
}

export default defineHandler({
  uc: 'UC-047',
  operations: { listPmAttempts },
})
