// @vitest-environment jsdom
import { afterEach, beforeEach, describe, it, vi } from 'vitest'
import { ATTEMPT_SCORED, CASE_NEW, CASE_OLD, expectInlineCode, openApp, pmRoutes, stubFetch, toAttemptsOf, type Screen } from './UC-045_fixture'

let screen: Screen | null = null

beforeEach(() => {
  localStorage.clear()
  sessionStorage.clear()
})

afterEach(async () => {
  if (screen) await screen.close()
  screen = null
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
})

const SCORED = '自己採点を終えた'

describe('UC-047 見返す取り組みの行内のコード', () => {
  // @covers REQ-747#inline-code-rendered
  it('見返す取り組みの午後の解説の考え方とありがちな誤り・採点の観点の行内のコードは、逆引用符を出さずに中身が等幅の語として示される', async () => {
    const code = { reasoning: 'HttpOnly', pitfall: 'SameSite', point: 'Secure' }
    const [first, second] = ATTEMPT_SCORED.reveal.items
    const attempt = {
      ...ATTEMPT_SCORED,
      reveal: {
        ...ATTEMPT_SCORED.reveal,
        items: [
          {
            ...first,
            points: [{ id: 'p1', text: `Cookie の \`${code.point}\` 属性を答えている` }],
            explanation: { ...first.explanation!, reasoning: `Cookie に \`${code.reasoning}\` 属性を付けると、スクリプトから読めない。`, pitfalls: [`\`${code.pitfall}\` だけでは盗み見を防げない。`] },
          },
          second,
        ],
      },
    }
    stubFetch(pmRoutes((p) => (p === `/api/pm/attempts/${ATTEMPT_SCORED.id}` ? { body: attempt } : undefined)), 'ap')
    screen = await openApp('ap', '/')
    await toAttemptsOf(screen, '情報セキュリティ', CASE_NEW.title, [CASE_NEW.title, CASE_OLD.title])
    await screen.untilText(SCORED)
    const row = screen.controlNear(SCORED, /./, ['答え中', '答えを出した'])
    if (!row) throw new Error('自己採点を終えた取り組みを開く操作が無い')
    await screen.click(row)
    await screen.untilText('スクリプトから読めない')
    expectInlineCode(screen.host, code.reasoning, '午後の解説の考え方')
    expectInlineCode(screen.host, code.pitfall, 'ありがちな誤り')
    expectInlineCode(screen.host, code.point, '採点の観点')
  })
})
