// @vitest-environment jsdom
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  ATTEMPT_ID,
  OTHER_ATTEMPT_ID,
  S1A,
  S2,
  attemptOf,
  closeScreen,
  corruptStorageHolding,
  enterAnswering,
  inputOf,
  openCaseScreen,
  press,
  readDraft,
  resetStorage,
  stubBackend,
  type,
  writeDraft,
  type PmDraft,
} from './UC-046_fixture'

const SAVED_AT = 1766200300
const saved = () => attemptOf({ savedAt: SAVED_AT, answers: [{ itemId: S1A, text: 'WAF' }] })

async function shownWith(draft: PmDraft | null, corrupt = false): Promise<string> {
  resetStorage()
  stubBackend(saved())
  if (draft) await writeDraft(draft)
  if (corrupt) corruptStorageHolding(ATTEMPT_ID)
  await openCaseScreen()
  await enterAnswering()
  const value = inputOf(S1A).value
  await closeScreen()
  return value
}

const draftHas = (itemId: string, text: string, attemptId = ATTEMPT_ID) =>
  vi.waitFor(
    async () => {
      const d = await readDraft(attemptId)
      expect(d, '答えの下書きが端末に残っていない').not.toBeNull()
      expect(d!.answers.find((a) => a.itemId === itemId)?.text).toBe(text)
      return d!
    },
    { timeout: 3000, interval: 50 },
  )

beforeEach(() => {
  resetStorage()
})

afterEach(closeScreen)

describe('UC-046 答えの下書き', () => {
  // @covers REQ-738#draft-written
  it('答え中の取り組みの午後の答えを書き換えると、その取り組みの答えの下書きが時刻とともに端末に残る', async () => {
    stubBackend(attemptOf())
    await openCaseScreen()
    await enterAnswering()
    const before = Math.floor(Date.now() / 1000)
    await type(S1A, 'WAF')
    const d = await draftHas(S1A, 'WAF')
    expect(d.attemptId).toBe(ATTEMPT_ID)
    expect(Number.isInteger(d.savedAt), '下書きの時刻が epoch 秒の整数でない').toBe(true)
    expect(d.savedAt).toBeGreaterThanOrEqual(before - 1)
    await type(S2, '目的の答え')
    await draftHas(S2, '目的の答え')
  })

  // @covers REQ-738#draft-per-attempt
  it('答えの下書きは取り組みごとで、別の取り組みの答えの下書きを上書きしない', async () => {
    const other: PmDraft = { attemptId: OTHER_ATTEMPT_ID, answers: [{ itemId: S1A, text: '別の取り組みの答え' }], savedAt: 1766100000 }
    await writeDraft(other)
    stubBackend(attemptOf())
    await openCaseScreen()
    await enterAnswering()
    await type(S1A, 'WAF')
    await draftHas(S1A, 'WAF')
    expect(await readDraft(OTHER_ATTEMPT_ID)).toEqual(other)
  })

  // @covers REQ-739#newer-draft-restored
  it('保存した午後の答えより新しいか同じ時刻の答えの下書きがあると、下書きの午後の答えが示される', async () => {
    expect(await shownWith({ attemptId: ATTEMPT_ID, answers: [{ itemId: S1A, text: 'IPS' }], savedAt: SAVED_AT + 100 }), '新しい下書き').toBe('IPS')
    expect(await shownWith({ attemptId: ATTEMPT_ID, answers: [{ itemId: S1A, text: 'IDS' }], savedAt: SAVED_AT }), '同じ時刻の下書き').toBe('IDS')
  })

  // @covers REQ-739#older-draft-ignored
  it('保存した午後の答えより古い答えの下書きは示されず、保存した午後の答えが示される', async () => {
    expect(await shownWith({ attemptId: ATTEMPT_ID, answers: [{ itemId: S1A, text: 'IPS' }], savedAt: SAVED_AT - 1 })).toBe('WAF')
  })

  // @covers REQ-739#no-draft
  it('答えの下書きが無いと、保存した午後の答えが示される', async () => {
    expect(await shownWith(null)).toBe('WAF')
  })

  // @covers REQ-739#broken-draft-ignored
  it('形の読めない答えの下書きは無いものとして扱われ、保存した午後の答えが示される', async () => {
    expect(await shownWith({ attemptId: ATTEMPT_ID, answers: [{ itemId: S1A, text: 'IPS' }], savedAt: SAVED_AT + 100 }, true)).toBe('WAF')
    expect(await readDraft(ATTEMPT_ID)).toBeNull()
  })

  // @covers REQ-739#persist-v1-compat
  it('配備された版が書いた答えの下書きの見本が、今のコードで答えの下書きとして読める', async () => {
    const fixture = JSON.parse(readFileSync(join(process.cwd(), 'contracts', 'fixtures', 'pm-draft-v1.json'), 'utf8')) as {
      drafts: Array<{ key: string; value: string }>
    }
    expect(fixture.drafts.length, '見本が無い').toBeGreaterThan(0)
    for (const sample of fixture.drafts) {
      const expected = JSON.parse(sample.value) as PmDraft
      resetStorage()
      localStorage.setItem(sample.key, sample.value)
      expect(await readDraft(expected.attemptId), `見本 ${sample.key} が読めない`).toEqual(expected)
    }
  })

  // @covers REQ-740#draft-discarded-on-reveal
  it('答えを出したあと、その取り組みの答えの下書きが端末に無い', async () => {
    const b = stubBackend(attemptOf())
    await openCaseScreen()
    await enterAnswering()
    await type(S1A, 'WAF')
    await draftHas(S1A, 'WAF')
    await press('revealPmAnswers')
    expect(b.sent('revealPmAnswers').length, '答えを出す求めが送られていない').toBe(1)
    await vi.waitFor(async () => expect(await readDraft(ATTEMPT_ID), '答えを出した後も下書きが残っている').toBeNull(), { timeout: 3000, interval: 50 })
  })

  // @covers REQ-740#kept-when-reveal-fails
  it('答えを出す求めが届かないか断られたとき、答えの下書きは残る', async () => {
    const b = stubBackend(attemptOf())
    await openCaseScreen()
    await enterAnswering()
    await type(S1A, 'WAF')
    await draftHas(S1A, 'WAF')
    b.failing.add('revealPmAnswers')
    await press('revealPmAnswers')
    expect(b.sent('revealPmAnswers').length).toBe(1)
    expect((await readDraft(ATTEMPT_ID))?.answers.find((a) => a.itemId === S1A)?.text, '届かなかったのに下書きが消えた').toBe('WAF')
    b.failing.delete('revealPmAnswers')
    b.refusing.set('revealPmAnswers', { status: 409, code: 'CONFLICT' })
    await press('revealPmAnswers')
    expect(b.sent('revealPmAnswers').length).toBe(2)
    expect((await readDraft(ATTEMPT_ID))?.answers.find((a) => a.itemId === S1A)?.text, '断られたのに下書きが消えた').toBe('WAF')
  })
})
