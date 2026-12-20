import { describe, expect, it } from 'vitest'
import { CASE_ID, LEAVES, ME, MODIFIED_CASE, OTHER, S1A, pmWorld, readAttempt, reveal, save, score, start, type PmWorld } from './UC-046_fixture'

const UNKNOWN_ID = '00000000-0000-4000-8000-000000000000'
const OTHER_LEAF = '2024r06a-pm01-s1-a'

function attemptsOf(w: PmWorld, id: string, leaf: string) {
  return {
    read: () => w.call('GET', `/api/pm/attempts/${id}`, undefined, ME),
    save: () => w.call('PUT', `/api/pm/attempts/${id}/answers`, { answers: [{ itemId: leaf, text: '書き換え' }] }, ME),
    reveal: () => w.call('POST', `/api/pm/attempts/${id}/reveal`, { answers: [{ itemId: leaf, text: '書き換え' }] }, ME),
    score: () =>
      w.call(
        'PUT',
        `/api/pm/attempts/${id}/scores`,
        { scores: (leaf === OTHER_LEAF ? [OTHER_LEAF] : LEAVES).map((itemId) => ({ itemId, selfScore: 0, pointsChecked: [] })) },
        ME,
      ),
  }
}

describe('UC-046 本人の取り組みだけを開く', () => {
  // @covers REQ-736#other-users-attempt-not-found
  it('他の人の取り組みを開く・保存する・答えを出す・自己採点するどれもが、見つからないこととして断られる', async () => {
    const w = await pmWorld()
    const answering = await start(w, CASE_ID, OTHER)
    const revealed = await start(w, MODIFIED_CASE.id, OTHER)
    await reveal(w, revealed.id, [{ itemId: OTHER_LEAF, text: 'RADIUS' }], OTHER)
    for (const [label, target] of [
      ['答え中', attemptsOf(w, answering.id, S1A)],
      ['答えを出した', attemptsOf(w, revealed.id, OTHER_LEAF)],
    ] as const) {
      for (const [op, send] of Object.entries(target)) {
        const r = await send()
        expect(r.status, `${label}の他の人の取り組みを${op}が 404 でない`).toBe(404)
        expect(r.code, `${label}の他の人の取り組みを${op}`).toBe('NOT_FOUND')
      }
    }
  })

  // @covers REQ-736#others-unchanged
  it('他の人の取り組みへの求めを断ったあと、その取り組みの午後の答えと自己採点が変わらない', async () => {
    const w = await pmWorld()
    const answering = await start(w, CASE_ID, OTHER)
    await save(w, answering.id, [{ itemId: S1A, text: 'WAF' }], OTHER)
    const scoredStart = await start(w, MODIFIED_CASE.id, OTHER)
    await reveal(w, scoredStart.id, [{ itemId: OTHER_LEAF, text: 'RADIUS' }], OTHER)
    await score(w, scoredStart.id, [{ itemId: OTHER_LEAF, selfScore: 2, pointsChecked: ['p1'] }], OTHER)
    const beforeAnswering = await readAttempt(w, answering.id, OTHER)
    const beforeScored = await readAttempt(w, scoredStart.id, OTHER)

    const a = attemptsOf(w, answering.id, S1A)
    await a.save()
    await a.reveal()
    await a.score()
    const s = attemptsOf(w, scoredStart.id, OTHER_LEAF)
    await s.save()
    await s.reveal()
    await s.score()

    expect(await readAttempt(w, answering.id, OTHER)).toEqual(beforeAnswering)
    expect(await readAttempt(w, scoredStart.id, OTHER)).toEqual(beforeScored)
  })

  // @covers REQ-736#unknown-attempt-not-found
  it('無い取り組みへのどの求めも、他の人の取り組みと同じ断りになる', async () => {
    const w = await pmWorld()
    const others = await start(w, CASE_ID, OTHER)
    const other = attemptsOf(w, others.id, S1A)
    const unknown = attemptsOf(w, UNKNOWN_ID, S1A)
    for (const op of ['read', 'save', 'reveal', 'score'] as const) {
      const o = await other[op]()
      const u = await unknown[op]()
      expect(u.status, `無い取り組みを${op}が 404 でない`).toBe(404)
      expect(u.code).toBe('NOT_FOUND')
      expect({ status: u.status, code: u.code, json: u.json }, `無い取り組みと他の人の取り組みで${op}の断りが違う`).toEqual({ status: o.status, code: o.code, json: o.json })
    }
  })
})
