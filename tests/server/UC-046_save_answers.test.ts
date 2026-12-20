import { describe, expect, it } from 'vitest'
import {
  ALL_GOOD,
  OTHER_LEAF,
  S1,
  S1A,
  S2,
  S3,
  S3_1B,
  answerMap,
  filled,
  pmWorld,
  readAttempt,
  reveal,
  save,
  score,
  start,
} from './UC-046_fixture'

const chars = (n: number) => 'あ'.repeat(n)

describe('UC-046 午後の答えを保存する', () => {
  // @covers REQ-729#save-answers
  it('保存した午後の答えが、取り組みを開き直すと返る', async () => {
    const w = await pmWorld()
    const a = await start(w)
    const saved = await save(w, a.id, [
      { itemId: S1A, text: 'WAF' },
      { itemId: S2, text: 'スクリプトを動かさないため' },
    ])
    expect(saved.status).toBe('answering')
    expect(typeof saved.savedAt).toBe('number')
    const reopened = await readAttempt(w, a.id)
    expect(answerMap(reopened)).toMatchObject({ [S1A]: 'WAF', [S2]: 'スクリプトを動かさないため' })
  })

  // @covers REQ-729#last-save-wins
  it('同じ設問の葉に続けて保存すると、最後の午後の答えだけが残る', async () => {
    const w = await pmWorld()
    const a = await start(w)
    await save(w, a.id, [{ itemId: S1A, text: 'IDS' }])
    await save(w, a.id, [{ itemId: S1A, text: 'IPS' }])
    await save(w, a.id, [{ itemId: S1A, text: 'WAF' }])
    const reopened = await readAttempt(w, a.id)
    expect(reopened.answers.filter((x: { itemId: string }) => x.itemId === S1A)).toEqual([{ itemId: S1A, text: 'WAF' }])
  })

  // @covers REQ-729#unsent-items-kept
  it('一部の設問の葉だけを送ると、送らなかった設問の葉の午後の答えは前のまま', async () => {
    const w = await pmWorld()
    const a = await start(w)
    await save(w, a.id, [
      { itemId: S1A, text: 'WAF' },
      { itemId: S2, text: '最初の答え' },
    ])
    await save(w, a.id, [{ itemId: S2, text: '書き直した答え' }])
    expect(answerMap(await readAttempt(w, a.id))).toMatchObject({ [S1A]: 'WAF', [S2]: '書き直した答え' })
  })

  // @covers REQ-730#save-after-reveal-rejected
  it('答えを出した後と自己採点を終えた後の保存は、今の状態では受け付けないとして断られ、午後の答えが変わらない', async () => {
    const w = await pmWorld()
    const a = await start(w)
    await reveal(w, a.id, [{ itemId: S1A, text: 'WAF' }])
    const afterReveal = await w.call('PUT', `/api/pm/attempts/${a.id}/answers`, { answers: [{ itemId: S1A, text: 'IDS' }] })
    expect(afterReveal.status).toBe(409)
    expect(afterReveal.code).toBe('CONFLICT')
    expect(answerMap(await readAttempt(w, a.id))[S1A]).toBe('WAF')

    await score(w, a.id, ALL_GOOD)
    const afterScore = await w.call('PUT', `/api/pm/attempts/${a.id}/answers`, { answers: [{ itemId: S1A, text: 'IDS' }] })
    expect(afterScore.status).toBe(409)
    expect(afterScore.code).toBe('CONFLICT')
    expect(answerMap(await readAttempt(w, a.id))[S1A]).toBe('WAF')
  })

  // @covers REQ-731#not-a-leaf-of-the-case
  it('他の事例の設問・子を持つ設問・無い設問への答えは、保存でも答えを出す求めでも入力が正しくないとして断られる', async () => {
    const w = await pmWorld()
    const a = await start(w)
    for (const itemId of [OTHER_LEAF, S1, S3, '2025r07a-pm01-s9-z']) {
      const saved = await w.call('PUT', `/api/pm/attempts/${a.id}/answers`, { answers: [{ itemId, text: 'WAF' }] })
      expect(saved.status, `保存で ${itemId} への答えが断られない`).toBe(400)
      expect(saved.code).toBe('INVALID_INPUT')
      const revealed = await w.call('POST', `/api/pm/attempts/${a.id}/reveal`, { answers: [{ itemId, text: 'WAF' }] })
      expect(revealed.status, `答えを出す求めで ${itemId} への答えが断られない`).toBe(400)
      expect(revealed.code).toBe('INVALID_INPUT')
    }
    const reopened = await readAttempt(w, a.id)
    expect(reopened.status).toBe('answering')
    expect(filled(reopened)).toEqual({})
  })

  // @covers REQ-731#too-long
  it('長さの上限ちょうどの答えは受け付け、1 字超える答えは保存でも答えを出す求めでも断られる', async () => {
    const w = await pmWorld()
    const a = await start(w)
    const atLimit = await save(w, a.id, [{ itemId: S2, text: chars(400) }])
    expect(answerMap(atLimit)[S2], '字数の指定を超えても長さの上限の内なら受け付ける').toBe(chars(400))
    const over = await w.call('PUT', `/api/pm/attempts/${a.id}/answers`, { answers: [{ itemId: S3_1B, text: chars(401) }] })
    expect(over.status).toBe(400)
    expect(over.code).toBe('INVALID_INPUT')
    const overReveal = await w.call('POST', `/api/pm/attempts/${a.id}/reveal`, { answers: [{ itemId: S3_1B, text: chars(401) }] })
    expect(overReveal.status).toBe(400)
    expect(overReveal.code).toBe('INVALID_INPUT')
    const reopened = await readAttempt(w, a.id)
    expect(reopened.status).toBe('answering')
    expect(answerMap(reopened)[S3_1B] ?? '').toBe('')
  })

  // @covers REQ-731#no-partial-change
  it('断られた求めが含む他の正しい答えは残らない', async () => {
    const w = await pmWorld()
    const a = await start(w)
    await save(w, a.id, [{ itemId: S1A, text: 'WAF' }])
    const tooLong = await w.call('PUT', `/api/pm/attempts/${a.id}/answers`, {
      answers: [
        { itemId: S1A, text: 'IDS' },
        { itemId: S2, text: chars(401) },
      ],
    })
    expect(tooLong.status).toBe(400)
    const notLeaf = await w.call('PUT', `/api/pm/attempts/${a.id}/answers`, {
      answers: [
        { itemId: S1A, text: 'IPS' },
        { itemId: S1, text: 'WAF' },
      ],
    })
    expect(notLeaf.status).toBe(400)
    const revealMixed = await w.call('POST', `/api/pm/attempts/${a.id}/reveal`, {
      answers: [
        { itemId: S1A, text: 'FW' },
        { itemId: OTHER_LEAF, text: 'RADIUS' },
      ],
    })
    expect(revealMixed.status).toBe(400)
    const reopened = await readAttempt(w, a.id)
    expect(reopened.status, '断られた答えを出す求めで取り組みが答えを出した状態になった').toBe('answering')
    expect(filled(reopened)).toEqual({ [S1A]: 'WAF' })
  })
})
