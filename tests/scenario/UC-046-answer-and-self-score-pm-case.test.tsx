// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  CASE,
  REVEAL,
  S1A,
  S2,
  act,
  closeScreen,
  leafBoxAfterReveal,
  nameOf,
  openCaseScreen,
  press,
  resetStorage,
  screenText,
  settle,
  squash,
  stubBackend,
  type,
} from '../client/UC-046_fixture'

const MY_S2 = '入力値に含まれるスクリプトを実行させないため'

async function choose(itemId: string, mark: '○' | '△' | '×', pointText: string) {
  const box = leafBoxAfterReveal(itemId)
  const stage = [...box.querySelectorAll<HTMLElement>('button, [role="radio"], input[type="radio"], label')].find((el) => nameOf(el).startsWith(mark))
  expect(stage, `${itemId} に ${mark} の選択肢が無い`).toBeDefined()
  await act(() => stage!.click())
  const point = [...box.querySelectorAll<HTMLInputElement>('input[type="checkbox"]')].find((el) => nameOf(el).includes(pointText))
  expect(point, `${itemId} に採点の観点「${pointText}」の選択肢が無い`).toBeDefined()
  await act(() => point!.click())
  await settle()
}

beforeEach(() => {
  resetStorage()
})

afterEach(closeScreen)

describe('UC-046 事例を読んで自分の答えを書き、答えを出してから解答例と採点の観点で自己採点する', () => {
  // @scenario UC-046
  it('事例を開いて答え始め、設問の葉ごとに午後の答えを書いて答えを出し、○・△・× と採点の観点を選んで自己採点を終える', async () => {
    const backend = stubBackend(null)
    await openCaseScreen(CASE.id)
    await press('startPmAttempt')
    await type(S1A, 'WAF')
    await type(S2, MY_S2)
    await press('revealPmAnswers')
    await choose(S1A, '○', REVEAL.items[0].points[0].text)
    await choose(S2, '△', REVEAL.items[1].points[1].text)
    await press('recordPmSelfScores')

    expect(backend.attempt?.status, '取り組みが自己採点を終えた状態で記録に残っていない').toBe('scored')
    expect(backend.attempt?.scores).toEqual(
      expect.arrayContaining([
        { itemId: S1A, selfScore: 2, pointsChecked: ['p1'] },
        { itemId: S2, selfScore: 1, pointsChecked: ['p2'] },
      ]),
    )
    const shown = screenText()
    expect(shown, '設問の葉の午後の答えが示されていない').toContain('WAF')
    expect(shown).toContain(MY_S2)
    expect(squash(leafBoxAfterReveal(S1A).textContent), '設問の葉ごとの段が示されていない').toContain('○')
    expect(squash(leafBoxAfterReveal(S2).textContent)).toContain('△')
    expect(squash(leafBoxAfterReveal(S1A).textContent), '選んだ採点の観点が示されていない').toContain(REVEAL.items[0].points[0].text)
    expect(squash(leafBoxAfterReveal(S2).textContent)).toContain(REVEAL.items[1].points[1].text)
    expect(shown, '取り組みの ○・△・× の内訳が示されていない').toMatch(/○\D{0,6}1/)
    expect(shown).toMatch(/△\D{0,6}1/)
    expect(shown).toMatch(/×\D{0,6}0/)
  })
})
