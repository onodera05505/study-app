import { describe, expect, it } from 'vitest'
import {
  ALL_GOOD,
  ANSWER_FIELDS,
  CASE,
  CASE_ID,
  S1A,
  S2,
  SECRET_TEXTS,
  answerMap,
  keysDeep,
  openCase,
  pmWorld,
  readAttempt,
  reveal,
  save,
  score,
  start,
  stringsDeep,
  type Json,
} from './UC-046_fixture'

const openRows = (w: Awaited<ReturnType<typeof pmWorld>>) =>
  w.db.prepare("SELECT id FROM pm_attempts WHERE case_id = ? AND status <> 'scored'").all(CASE_ID) as Array<{ id: string }>

function withoutAnswers(label: string, body: Json) {
  expect(body.reveal, `${label} の応答に答えを出した後の欄がある`).toBeNull()
  const keys = keysDeep(body)
  for (const k of ANSWER_FIELDS) expect(keys.has(k), `${label} の応答に ${k} がある`).toBe(false)
  const strings = stringsDeep(body).join('\n')
  for (const secret of SECRET_TEXTS(CASE)) expect(strings, `${label} の応答に答えを出す前に渡さない文がある: ${secret}`).not.toContain(secret)
}

describe('UC-046 答え始める', () => {
  // @covers REQ-726#no-attempt-for-unknown-case
  it('投入されていない事例で答え始めると、見つからないこととして断られ、取り組みが作られない', async () => {
    const w = await pmWorld()
    const r = await w.call('POST', '/api/pm/cases/2025r07a-pm09/attempts', {})
    expect(r.status).toBe(404)
    expect(r.code).toBe('NOT_FOUND')
    expect(w.db.prepare('SELECT COUNT(*) AS n FROM pm_attempts').get()).toEqual({ n: 0 })
  })

  // @covers REQ-727#first-attempt
  it('取り組みの無い事例で答え始めると、午後の答えが空の答え中の取り組みが始まる', async () => {
    const w = await pmWorld()
    const a = await start(w)
    expect(a).toMatchObject({ caseId: CASE_ID, status: 'answering', answers: [], reveal: null, scores: null, tally: null, revealedAt: null, scoredAt: null })
    expect(typeof a.id).toBe('string')
    expect(typeof a.startedAt).toBe('number')
    expect((await openCase(w)).openAttemptId, '事例を開いても始めた取り組みが返らない').toBe(a.id)
  })

  // @covers REQ-727#retry-after-scored
  it('自己採点を終えた取り組みだけがある事例で答え始めると、前の取り組みを変えずに新しい取り組みが始まる', async () => {
    const w = await pmWorld()
    const first = await start(w)
    await reveal(w, first.id, [{ itemId: S1A, text: 'WAF' }])
    const scored = await score(w, first.id, ALL_GOOD)
    const again = await start(w)
    expect(again.id, '自己採点を終えた取り組みが返った').not.toBe(first.id)
    expect(again).toMatchObject({ status: 'answering', answers: [], reveal: null, scores: null })
    expect(await readAttempt(w, first.id), '前の取り組みが変わった').toEqual(scored)
  })

  // @covers REQ-728#resume-answering
  it('答え中の取り組みがある事例で答え始めると、新しく作らず、保存した午後の答えとともにその取り組みが返る', async () => {
    const w = await pmWorld()
    const first = await start(w)
    await save(w, first.id, [{ itemId: S1A, text: 'WAF' }])
    const again = await start(w)
    expect(again.id).toBe(first.id)
    expect(again.status).toBe('answering')
    expect(answerMap(again)[S1A]).toBe('WAF')
    expect(openRows(w)).toHaveLength(1)
  })

  // @covers REQ-728#resume-revealed
  it('答えを出して自己採点の前の取り組みがある事例で答え始めると、その取り組みが返る', async () => {
    const w = await pmWorld()
    const first = await start(w)
    const revealed = await reveal(w, first.id, [{ itemId: S1A, text: 'WAF' }])
    const again = await start(w)
    expect(again.id).toBe(first.id)
    expect(again.status).toBe('revealed')
    expect(again.answers).toEqual(revealed.answers)
    expect(openRows(w)).toHaveLength(1)
  })

  // @covers REQ-728#concurrent-start-one-attempt
  it('同時に届いた 2 つの答え始める求めのあとも、自己採点を終えていない取り組みは 1 つ', async () => {
    const w = await pmWorld()
    const [a, b] = await Promise.all([w.call('POST', `/api/pm/cases/${CASE_ID}/attempts`, {}), w.call('POST', `/api/pm/cases/${CASE_ID}/attempts`, {})])
    expect([a.status, b.status]).toEqual([200, 200])
    expect(a.json.id).toBe(b.json.id)
    expect(openRows(w)).toHaveLength(1)
  })

  // @covers REQ-725#answering-attempt-without-answers
  it('答え中の取り組みを始める・保存する・開くどの応答にも、解答例・午後の解説・採点の観点・出題趣旨・採点講評が無い', async () => {
    const w = await pmWorld()
    const started = await start(w)
    withoutAnswers('始める', started)
    withoutAnswers('保存する', await save(w, started.id, [{ itemId: S2, text: 'スクリプトを動かさないため' }]))
    withoutAnswers('開く', await readAttempt(w, started.id))
    withoutAnswers('答え中に答え始め直す', await start(w))
  })
})
