// @vitest-environment jsdom
import { afterEach, beforeEach, describe, it, vi } from 'vitest'
import { GUIDE_SECURITY, expectInlineCode, openApp, pmRoutes, stubFetch, toField, type Screen } from './UC-045_fixture'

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

describe('UC-045 解き方の教材の行内のコード', () => {
  // @covers REQ-717#guide-inline-code
  it('解き方の教材の本文の逆引用符で囲んだ行内のコードは、逆引用符を出さずに中身が等幅の語として示される', async () => {
    const words = ['nslookup', 'Set-Cookie']
    const body = `### 読み方\n\n名前の解決は \`${words[0]}\` で確かめる。\n\n- 応答の \`${words[1]}\` の属性を本文から拾う。`
    const guide = { ...GUIDE_SECURITY, guide: { ...GUIDE_SECURITY.guide, body } }
    stubFetch(pmRoutes((p) => (p === '/api/pm/fields/security' ? { body: guide } : undefined)), 'ap')
    screen = await openApp('ap', '/')
    await toField(screen, GUIDE_SECURITY.field.name)
    await screen.untilText('名前の解決は')
    for (const w of words) expectInlineCode(screen.host, w, '解き方の教材')
  })
})
