// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { expectEmphasized, expectNotationRendered, notationOf } from './UC-045_fixture'
import {
  REVEAL,
  S1A,
  S2,
  act,
  attemptOf,
  closeScreen,
  enterAnswering,
  hostEl,
  leafBoxAfterReveal,
  nameOf,
  openCaseScreen,
  press,
  resetStorage,
  screenText,
  settle,
  stubBackend,
  type,
} from './UC-046_fixture'

const NOTICE = /(記録|保存)(しました|できました|されました|が完了)/

async function stage(itemId: string, mark: '○' | '△' | '×') {
  const box = leafBoxAfterReveal(itemId)
  const controls = [...box.querySelectorAll<HTMLElement>('button, [role="radio"], input[type="radio"], label')]
  const el = controls.find((c) => nameOf(c).startsWith(mark))
  expect(el, `${itemId} に ${mark} の選択肢が無い`).toBeDefined()
  await act(async () => {
    el!.click()
  })
  await settle()
}

async function revealed() {
  await openCaseScreen()
  await enterAnswering()
  await type(S1A, 'WAF')
  await type(S2, 'スクリプトを動かさないため')
  await press('revealPmAnswers')
}

beforeEach(() => {
  resetStorage()
})

afterEach(closeScreen)

describe('UC-046 答えを出した後の自前の物の記法', () => {
  // @covers REQ-732#notation-rendered
  it('午後の解説の考え方とありがちな誤り・採点の観点・出題趣旨と採点講評の要約の記法は、記号が文字のまま出ずに描かれて示される', async () => {
    const b = stubBackend(attemptOf())
    const n = notationOf('考え方')
    const intent = notationOf('趣旨')
    const words = { pitfall: '誤りの語', point: '観点の語', review: '講評の語' }
    const [first, second] = REVEAL.items
    b.reveal = {
      items: [
        {
          ...first,
          points: [{ id: 'p1', text: `**${words.point}**を答えている` }],
          explanation: { ...first.explanation, reasoning: n.md, pitfalls: [`**${words.pitfall}**に気を付ける。`] },
        },
        second,
      ],
      caseReview: { ...REVEAL.caseReview, intent: intent.md, review: `**${words.review}**が多かった。` },
    }
    await revealed()
    expect(b.sent('revealPmAnswers').length, '前提: 答えを出していない').toBe(1)
    expectNotationRendered(hostEl(), n, '午後の解説の考え方')
    expectNotationRendered(hostEl(), intent, '出題趣旨の要約')
    expectEmphasized(hostEl(), words.pitfall, 'ありがちな誤り')
    expectEmphasized(hostEl(), words.point, '採点の観点')
    expectEmphasized(hostEl(), words.review, '採点講評の要約')
  })
})

describe('UC-046 自己採点を記録できたことの知らせ', () => {
  // @covers REQ-734#recorded-notice
  it('自己採点の記録が受け付けられると記録できたことが示され、記録し直したときも示される', async () => {
    const b = stubBackend(attemptOf())
    await revealed()
    expect(screenText(), '記録する前から記録できたことが示されている').not.toMatch(NOTICE)
    await stage(S1A, '○')
    await stage(S2, '△')
    await press('recordPmSelfScores')
    expect(b.sent('recordPmSelfScores').length, '前提: 自己採点の記録が送られていない').toBe(1)
    expect(screenText(), '自己採点を記録できたことが示されない').toMatch(NOTICE)
    await stage(S2, '×')
    await press('recordPmSelfScores')
    expect(b.sent('recordPmSelfScores').length, '前提: 自己採点の記録し直しが送られていない').toBe(2)
    expect(screenText(), '記録し直したときに記録できたことが示されない').toMatch(NOTICE)
  })
})
