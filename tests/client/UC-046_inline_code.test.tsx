// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { expectInlineCode } from './UC-045_fixture'
import { REVEAL, S1A, S2, attemptOf, closeScreen, enterAnswering, hostEl, openCaseScreen, press, resetStorage, stubBackend, type } from './UC-046_fixture'

beforeEach(() => {
  resetStorage()
})

afterEach(closeScreen)

describe('UC-046 答えを出した後の自前の物の行内のコード', () => {
  // @covers REQ-732#inline-code-rendered
  it('午後の解説の考え方とありがちな誤り・採点の観点・出題趣旨と採点講評の要約の行内のコードは、逆引用符を出さずに中身が等幅の語として示される', async () => {
    const b = stubBackend(attemptOf())
    const code = { reasoning: 'HttpOnly', pitfall: 'SameSite', point: 'Secure', intent: 'Content-Security-Policy', review: 'X-Frame-Options' }
    const [first, second] = REVEAL.items
    b.reveal = {
      items: [
        {
          ...first,
          points: [{ id: 'p1', text: `Cookie の \`${code.point}\` 属性を答えている` }],
          explanation: { ...first.explanation, reasoning: `Cookie に \`${code.reasoning}\` 属性を付けると、スクリプトから読めない。`, pitfalls: [`\`${code.pitfall}\` だけでは盗み見を防げない。`] },
        },
        second,
      ],
      caseReview: { ...REVEAL.caseReview, intent: `\`${code.intent}\` による対策の理解を問う。`, review: `\`${code.review}\` の目的を取り違えた答えが多かった。` },
    }
    await openCaseScreen()
    await enterAnswering()
    await type(S1A, 'WAF')
    await type(S2, 'スクリプトを動かさないため')
    await press('revealPmAnswers')
    expect(b.sent('revealPmAnswers').length, '前提: 答えを出していない').toBe(1)
    expectInlineCode(hostEl(), code.reasoning, '午後の解説の考え方')
    expectInlineCode(hostEl(), code.pitfall, 'ありがちな誤り')
    expectInlineCode(hostEl(), code.point, '採点の観点')
    expectInlineCode(hostEl(), code.intent, '出題趣旨の要約')
    expectInlineCode(hostEl(), code.review, '採点講評の要約')
  })
})
