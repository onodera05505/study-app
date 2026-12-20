import { describe, expect, it } from 'vitest'
import {
  CASE,
  MODIFIED_CASE,
  S1A,
  S2,
  S3_1B,
  S3_2,
  answerMap,
  filled,
  pmWorld,
  readAttempt,
  reveal,
  save,
  start,
  type Json,
} from './UC-046_fixture'

const SENT = [
  { itemId: S1A, text: 'WAF' },
  { itemId: S2, text: '入力値に含まれるスクリプトを実行させないため' },
  { itemId: S3_1B, text: '' },
]

const leafOf = (id: string) => CASE.items.find((i) => i.id === id)!.leaf!
const revealItem = (attempt: Json, id: string) => (attempt.reveal.items as Json[]).find((i) => i.itemId === id)

describe('UC-046 答えを出す', () => {
  // @covers REQ-732#answers-fixed
  it('答えを出すと、送った午後の答えが取り組みの午後の答えとして確定し、空の答えの設問の葉は空のまま確定する', async () => {
    const w = await pmWorld()
    const a = await start(w)
    const revealed = await reveal(w, a.id, SENT)
    expect(revealed.status).toBe('revealed')
    expect(typeof revealed.revealedAt).toBe('number')
    expect(filled(revealed)).toEqual({ [S1A]: 'WAF', [S2]: '入力値に含まれるスクリプトを実行させないため' })
    expect(answerMap(revealed)[S3_1B] ?? '').toBe('')
    const reopened = await readAttempt(w, a.id)
    expect(reopened.status).toBe('revealed')
    expect(filled(reopened)).toEqual(filled(revealed))
  })

  // @covers REQ-732#unsent-items-fixed-as-saved
  it('一部の設問の葉だけを送って答えを出すと、送らなかった設問の葉は保存済みの午後の答えのまま確定する', async () => {
    const w = await pmWorld()
    const a = await start(w)
    await save(w, a.id, [
      { itemId: S1A, text: 'IDS' },
      { itemId: S2, text: '保存しておいた目的の答え' },
      { itemId: S3_2, text: 'イ' },
    ])
    const revealed = await reveal(w, a.id, [{ itemId: S1A, text: 'WAF' }])
    expect(revealed.status).toBe('revealed')
    const expected = { [S1A]: 'WAF', [S2]: '保存しておいた目的の答え', [S3_2]: 'イ' }
    expect(filled(revealed), '送らなかった設問の葉が保存済みの答えのまま確定していない').toEqual(expected)
    expect(answerMap(revealed)[S3_1B] ?? '', '保存も送りもしていない設問の葉が空でない').toBe('')
    expect(filled(await readAttempt(w, a.id)), '開き直すと確定した答えが違う').toEqual(expected)
  })

  // @covers REQ-732#ipa-and-own-distinct
  it('設問の葉ごとに、公開元の解答例と別解と、自前の採点の観点・午後の解説が別々の欄で返る', async () => {
    const w = await pmWorld()
    const a = await start(w)
    const revealed = await reveal(w, a.id, SENT)
    expect((revealed.reveal.items as Json[]).map((i) => i.itemId)).toEqual([S1A, S2, S3_1B, S3_2])
    for (const id of [S1A, S2, S3_1B, S3_2]) {
      const leaf = leafOf(id)
      const item = revealItem(revealed, id)
      expect(item.answerExample, `${id} の解答例と別解`).toEqual({ text: leaf.answerExample, alternatives: leaf.alternatives })
      expect(item.points, `${id} の採点の観点`).toEqual(leaf.explanation!.points)
      expect(item.explanation, `${id} の午後の解説`).toEqual({
        whereToRead: leaf.explanation!.whereToRead,
        reasoning: leaf.explanation!.reasoning,
        pitfalls: leaf.explanation!.pitfalls,
        topics: [],
      })
      expect(JSON.stringify(item.answerExample), `${id} の解答例に自前の物が混ざっている`).not.toContain(leaf.explanation!.reasoning)
    }
  })

  // @covers REQ-732#answer-note-shown
  it('備考のある解答例は備考を添えて返り、備考の無い解答例には備考の欄が無い', async () => {
    const withNote = { ...CASE, items: CASE.items.map((i) => (i.id === S2 && i.leaf ? { ...i, leaf: { ...i.leaf, note: '順不同' } } : i)) }
    const w = await pmWorld({ cases: [withNote] })
    const a = await start(w)
    const revealed = await reveal(w, a.id, SENT)
    const leaf = leafOf(S2)
    expect(revealItem(revealed, S2).answerExample, '備考が解答例に添えて返らない').toEqual({ text: leaf.answerExample, alternatives: leaf.alternatives, note: '順不同' })
    for (const id of [S1A, S3_1B, S3_2]) expect(Object.keys(revealItem(revealed, id).answerExample), `備考の無い ${id} の解答例に備考の欄がある`).not.toContain('note')
    const reopened = await readAttempt(w, a.id)
    expect(revealItem(reopened, S2).answerExample.note, '開き直すと備考が消える').toBe('順不同')
  })

  // @covers REQ-732#review-summary-with-citation
  it('出題趣旨と採点講評の要約が、要約であることと出典とともに返る', async () => {
    const w = await pmWorld()
    const a = await start(w)
    const revealed = await reveal(w, a.id, SENT)
    expect(revealed.reveal.caseReview.intent).toBe(CASE.review!.intent)
    expect(revealed.reveal.caseReview.review).toBe(CASE.review!.review)
    expect(revealed.reveal.caseReview.source).toContain(CASE.citation)
    expect(revealed.reveal.caseReview.source).toContain('要約')
  })

  // @covers REQ-732#no-review-field-without-review
  it('採点講評がまだ公開されていない事例では、出題趣旨の要約は返り、採点講評の欄は空で返る', async () => {
    const w = await pmWorld()
    const a = await start(w, MODIFIED_CASE.id)
    const revealed = await reveal(w, a.id, [{ itemId: '2024r06a-pm01-s1-a', text: 'RADIUS' }])
    expect(revealed.reveal.caseReview.intent).toBe(MODIFIED_CASE.review!.intent)
    expect(revealed.reveal.caseReview.review).toBeNull()
    expect(revealed.reveal.caseReview.source).toContain(MODIFIED_CASE.citation)
  })

  // @covers REQ-732#reopen-after-reveal
  it('答えを出した後の取り組みを開き直すと、同じ解答例・午後の解説・採点の観点・要約が返る', async () => {
    const w = await pmWorld()
    const a = await start(w)
    const revealed = await reveal(w, a.id, SENT)
    const reopened = await readAttempt(w, a.id)
    expect(reopened.reveal).toEqual(revealed.reveal)
  })

  // @covers REQ-730#reveal-twice-rejected
  it('答えを出した後の答えを出す求めは、今の状態では受け付けないとして断られ、午後の答えが変わらない', async () => {
    const w = await pmWorld()
    const a = await start(w)
    await save(w, a.id, [{ itemId: S1A, text: 'IDS' }])
    const revealed = await reveal(w, a.id, SENT)
    const twice = await w.call('POST', `/api/pm/attempts/${a.id}/reveal`, { answers: [{ itemId: S1A, text: 'FW' }] })
    expect(twice.status).toBe(409)
    expect(twice.code).toBe('CONFLICT')
    const reopened = await readAttempt(w, a.id)
    expect(filled(reopened)).toEqual(filled(revealed))
    expect(reopened.revealedAt).toBe(revealed.revealedAt)
  })
})
