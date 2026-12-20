import { describe, expect, it } from 'vitest'
import { ALL_GOOD, LEAVES, S1A, S2, S3_1B, S3_2, filled, pmWorld, readAttempt, reveal, score, scoreMap, start, type PmWorld } from './UC-046_fixture'

const MIXED = [
  { itemId: S1A, selfScore: 2, pointsChecked: ['p1'] },
  { itemId: S2, selfScore: 1, pointsChecked: ['p2'] },
  { itemId: S3_1B, selfScore: 0, pointsChecked: [] },
  { itemId: S3_2, selfScore: 2, pointsChecked: ['p1'] },
]

async function revealedAttempt(w: PmWorld): Promise<string> {
  const a = await start(w)
  await reveal(w, a.id, [
    { itemId: S1A, text: 'WAF' },
    { itemId: S2, text: '入力値に含まれるスクリプトを実行させないため' },
  ])
  return a.id
}

const sendScores = (w: PmWorld, id: string, scores: unknown) => w.call('PUT', `/api/pm/attempts/${id}/scores`, { scores })

async function expectInvalid(w: PmWorld, id: string, scores: unknown, label: string) {
  const r = await sendScores(w, id, scores)
  expect(r.status, `${label} が断られない`).toBe(400)
  expect(r.code, label).toBe('INVALID_INPUT')
}

describe('UC-046 自己採点を記録する', () => {
  // @covers REQ-733#score-before-reveal-rejected
  it('答え中の取り組みへの自己採点は、今の状態では受け付けないとして断られ、何も残らない', async () => {
    const w = await pmWorld()
    const a = await start(w)
    const r = await sendScores(w, a.id, ALL_GOOD)
    expect(r.status).toBe(409)
    expect(r.code).toBe('CONFLICT')
    const reopened = await readAttempt(w, a.id)
    expect(reopened).toMatchObject({ status: 'answering', scores: null, tally: null, scoredAt: null })
  })

  // @covers REQ-734#record-scores
  it('答えを出した後の取り組みに自己採点を送ると、それが残り、自己採点を終えた状態になり、内訳が段の数と合う', async () => {
    const w = await pmWorld()
    const id = await revealedAttempt(w)
    const scored = await score(w, id, MIXED)
    expect(scored.status).toBe('scored')
    expect(typeof scored.scoredAt).toBe('number')
    expect(scored.tally).toEqual({ good: 2, partial: 1, bad: 1 })
    expect(scoreMap(scored)).toEqual(Object.fromEntries(MIXED.map((s) => [s.itemId, { selfScore: s.selfScore, pointsChecked: s.pointsChecked }])))
    const reopened = await readAttempt(w, id)
    expect(reopened.status).toBe('scored')
    expect(scoreMap(reopened)).toEqual(scoreMap(scored))
    expect(reopened.tally).toEqual(scored.tally)
  })

  // @covers REQ-734#rescore-keeps-last
  it('自己採点を終えた取り組みに記録し直すと、最後の自己採点だけが残り、午後の答えは変わらない', async () => {
    const w = await pmWorld()
    const id = await revealedAttempt(w)
    const first = await score(w, id, MIXED)
    const allBad = LEAVES.map((itemId) => ({ itemId, selfScore: 0, pointsChecked: [] as string[] }))
    const second = await score(w, id, allBad)
    expect(second.tally).toEqual({ good: 0, partial: 0, bad: 4 })
    const reopened = await readAttempt(w, id)
    expect(reopened.status).toBe('scored')
    expect(scoreMap(reopened)).toEqual(Object.fromEntries(LEAVES.map((itemId) => [itemId, { selfScore: 0, pointsChecked: [] }])))
    expect(reopened.tally).toEqual({ good: 0, partial: 0, bad: 4 })
    expect(filled(reopened)).toEqual(filled(first))
  })

  // @covers REQ-735#outside-three-stages
  it('3 段の外の値（-1・3・小数・数でない値・欠落）を含む自己採点は、入力が正しくないとして断られる', async () => {
    const w = await pmWorld()
    const id = await revealedAttempt(w)
    const withFirst = (value: Record<string, unknown>) => [{ itemId: S1A, pointsChecked: [], ...value }, ...MIXED.slice(1)]
    for (const [label, value] of [
      ['-1', { selfScore: -1 }],
      ['3', { selfScore: 3 }],
      ['1.5', { selfScore: 1.5 }],
      ['文字の 2', { selfScore: '2' }],
      ['null', { selfScore: null }],
      ['段の欠落', {}],
    ] as const) {
      await expectInvalid(w, id, withFirst(value), `段 ${label}`)
    }
  })

  // @covers REQ-735#missing-leaf
  it('設問の葉の一部の段が無い自己採点は、入力が正しくないとして断られる', async () => {
    const w = await pmWorld()
    const id = await revealedAttempt(w)
    await expectInvalid(w, id, MIXED.slice(0, 3), '設問の葉が 1 つ欠けた自己採点')
    await expectInvalid(w, id, [MIXED[0]], '設問の葉が 1 つだけの自己採点')
  })

  // @covers REQ-735#unknown-point
  it('その設問の葉に無い採点の観点を含む自己採点は、入力が正しくないとして断られる', async () => {
    const w = await pmWorld()
    const id = await revealedAttempt(w)
    await expectInvalid(w, id, [{ itemId: S1A, selfScore: 2, pointsChecked: ['p9'] }, ...MIXED.slice(1)], 'どの設問の葉にも無い観点')
    await expectInvalid(w, id, [{ itemId: S1A, selfScore: 2, pointsChecked: ['p2'] }, ...MIXED.slice(1)], '別の設問の葉にだけある観点')
  })

  // @covers REQ-735#no-change-on-reject
  it('断られた自己採点のあと、取り組みの自己採点は求めの前のまま', async () => {
    const w = await pmWorld()
    const id = await revealedAttempt(w)
    const before = await readAttempt(w, id)
    await expectInvalid(w, id, [{ itemId: S1A, selfScore: 3, pointsChecked: [] }, ...MIXED.slice(1)], '自己採点の前の 3 段の外')
    expect(await readAttempt(w, id), '自己採点の前に断られた求めで取り組みが変わった').toEqual(before)

    const scored = await score(w, id, MIXED)
    await expectInvalid(w, id, [{ itemId: S1A, selfScore: 0, pointsChecked: ['p9'] }, ...MIXED.slice(1)], '記録し直しの無い観点')
    await expectInvalid(w, id, MIXED.slice(0, 2), '記録し直しの設問の葉の欠け')
    const reopened = await readAttempt(w, id)
    expect(scoreMap(reopened)).toEqual(scoreMap(scored))
    expect(reopened.tally).toEqual(scored.tally)
    expect(reopened.scoredAt).toBe(scored.scoredAt)
  })
})
