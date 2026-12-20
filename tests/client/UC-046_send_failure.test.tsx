// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  act,
  CASE_ID,
  REASON,
  REVEAL,
  S1A,
  S2,
  attemptOf,
  closeScreen,
  enterAnswering,
  hostEl,
  inputOf,
  leafBoxAfterReveal,
  nameOf,
  openCaseScreen,
  press,
  resetStorage,
  screenText,
  settle,
  stubBackend,
  trigger,
  type,
  WORDS,
} from './UC-046_fixture'

const EXAMPLE = REVEAL.items[1].answerExample.text

async function choose(itemId: string, mark: '○' | '△' | '×', pointText: string | null) {
  const box = leafBoxAfterReveal(itemId)
  const controls = [...box.querySelectorAll<HTMLElement>('button, [role="radio"], input[type="radio"], label')]
  const stage = controls.find((el) => nameOf(el).startsWith(mark))
  expect(stage, `${itemId} に ${mark} の選択肢が無い`).toBeDefined()
  await act(() => stage!.click())
  if (pointText) {
    const point = [...box.querySelectorAll<HTMLInputElement>('input[type="checkbox"]')].find((el) => [...(el.labels ?? [])].some((l) => (l.textContent ?? '').includes(pointText)))
    expect(point, `${itemId} に採点の観点「${pointText}」の選択肢が無い`).toBeDefined()
    await act(() => point!.click())
  }
  await settle()
}

const isChosen = (el: Element) =>
  el.getAttribute('aria-pressed') === 'true' || el.getAttribute('aria-checked') === 'true' || (el instanceof HTMLInputElement && el.checked)

function chosenIn(itemId: string): { stage: string | null; points: string[] } {
  const box = leafBoxAfterReveal(itemId)
  const stage = [...box.querySelectorAll<HTMLElement>('button, [role="radio"], input[type="radio"]')].find(isChosen)
  const stageName = stage ? nameOf(stage).slice(0, 1) || null : null
  const points = [...box.querySelectorAll<HTMLInputElement>('input[type="checkbox"]')].filter((el) => el.checked).map((el) => nameOf(el))
  return { stage: stageName, points }
}

beforeEach(() => {
  resetStorage()
})

afterEach(closeScreen)

describe('UC-046 送る求めが届かないとき', () => {
  // @covers REQ-742#save-failure-keeps-input
  it('保存が届かないとき、午後の答えが画面に残り、届かなかったことが示され、押し直せる', async () => {
    const b = stubBackend(attemptOf())
    await openCaseScreen()
    await enterAnswering()
    await type(S1A, 'WAF')
    b.failing.add('savePmAnswers')
    await press('savePmAnswers')
    expect(b.sent('savePmAnswers').length, '保存が送られていない').toBeGreaterThan(0)
    expect(screenText(), '届かなかったことが示されない').toContain(REASON)
    expect(inputOf(S1A).value, '届かなかった保存で午後の答えが消えた').toBe('WAF')
    b.failing.delete('savePmAnswers')
    const n = b.sent('savePmAnswers').length
    await press('savePmAnswers')
    const again = b.sent('savePmAnswers')
    expect(again.length, '押し直せない').toBeGreaterThan(n)
    expect(again[again.length - 1].body.answers).toEqual(expect.arrayContaining([{ itemId: S1A, text: 'WAF' }]))
  })

  // @covers REQ-742#reveal-failure-keeps-input
  it('答えを出す求めが届かないとき、午後の答えが画面に残り、解答例は示されず、押し直せる', async () => {
    const b = stubBackend(attemptOf())
    await openCaseScreen()
    await enterAnswering()
    await type(S1A, 'WAF')
    await type(S2, 'スクリプトを動かさないため')
    b.failing.add('revealPmAnswers')
    await press('revealPmAnswers')
    expect(b.sent('revealPmAnswers').length).toBe(1)
    expect(screenText(), '届かなかったことが示されない').toContain(REASON)
    expect(screenText(), '届かなかったのに解答例が示された').not.toContain(EXAMPLE)
    expect(inputOf(S1A).value).toBe('WAF')
    expect(inputOf(S2).value).toBe('スクリプトを動かさないため')
    b.failing.delete('revealPmAnswers')
    await press('revealPmAnswers')
    const sent = b.sent('revealPmAnswers')
    expect(sent.length, '押し直せない').toBe(2)
    expect(sent[1].body).toEqual(sent[0].body)
    expect(screenText(), '押し直して答えを出したのに解答例が示されない').toContain(EXAMPLE)
  })

  // @covers REQ-742#score-failure-keeps-input
  it('自己採点の記録が届かないとき、選んだ段と採点の観点が残り、届かなかったことが示され、押し直せる', async () => {
    const b = stubBackend(attemptOf())
    await openCaseScreen()
    await enterAnswering()
    await type(S1A, 'WAF')
    await press('revealPmAnswers')
    await choose(S1A, '○', REVEAL.items[0].points[0].text)
    await choose(S2, '△', REVEAL.items[1].points[1].text)
    b.failing.add('recordPmSelfScores')
    await press('recordPmSelfScores')
    expect(b.sent('recordPmSelfScores').length, '自己採点の記録が送られていない').toBe(1)
    expect(screenText(), '届かなかったことが示されない').toContain(REASON)
    expect(chosenIn(S1A).stage, '選んだ段が消えた').toBe('○')
    expect(chosenIn(S1A).points.join(' ')).toContain(REVEAL.items[0].points[0].text)
    expect(chosenIn(S2).stage).toBe('△')
    expect(chosenIn(S2).points.join(' ')).toContain(REVEAL.items[1].points[1].text)
    b.failing.delete('recordPmSelfScores')
    await press('recordPmSelfScores')
    const sent = b.sent('recordPmSelfScores')
    expect(sent.length, '押し直せない').toBe(2)
    expect(sent[1].body).toEqual(sent[0].body)
    expect(sent[1].body.scores).toEqual(
      expect.arrayContaining([
        { itemId: S1A, selfScore: 2, pointsChecked: ['p1'] },
        { itemId: S2, selfScore: 1, pointsChecked: ['p2'] },
      ]),
    )
  })

  // @covers REQ-742#start-failure-retry
  it('答え始める求めが届かないとき、届かなかったことが示され、押し直せる', async () => {
    const b = stubBackend(null)
    b.failing.add('startPmAttempt')
    await openCaseScreen(CASE_ID)
    const start = trigger('startPmAttempt', WORDS.startPmAttempt)
    expect(start, '答え始める操作が画面に無い').not.toBeNull()
    await press('startPmAttempt')
    expect(b.sent('startPmAttempt').length).toBe(1)
    expect(screenText(), '届かなかったことが示されない').toContain(REASON)
    b.failing.delete('startPmAttempt')
    await press('startPmAttempt')
    expect(b.sent('startPmAttempt').length, '押し直せない').toBe(2)
    await enterAnswering()
    expect(hostEl().contains(inputOf(S1A))).toBe(true)
  })
})
