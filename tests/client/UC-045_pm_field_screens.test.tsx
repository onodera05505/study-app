// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  EMPTY_WORDS,
  GUIDE_NETWORK,
  GUIDE_SECURITY,
  NETWORK_CASE,
  PM_FIELDS,
  RETRY,
  expectNotationRendered,
  notationOf,
  openApp,
  pmRoutes,
  stubFetch,
  toField,
  toPmFields,
  type Screen,
} from './UC-045_fixture'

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

const pmCalls = (calls: { path: string }[]) => calls.filter((c) => c.path.startsWith('/api/pm'))

describe('UC-045 午後の入口と分野の画面', () => {
  // @covers REQ-720#entry-on-home
  it('午後の区分を持つ学びのホームに午後の入口があり、開くと午後の分野の一覧が出る', async () => {
    const calls = stubFetch(pmRoutes(), 'ap')
    screen = await openApp('ap', '/')
    await screen.until(() => screen!.controls(/午後/).length > 0, 'ホームに午後の入口が無い')
    await toPmFields(screen)
    await screen.untilText(PM_FIELDS.fields[0].name)
    expect(calls.some((c) => c.path === '/api/pm/fields'), '午後の入口を開いても午後の分野の一覧を求めていない').toBe(true)
    for (const f of PM_FIELDS.fields) expect(screen.text(), `午後の分野「${f.name}」が一覧に出ていない`).toContain(f.name)
  })

  // @covers REQ-721#no-entry-on-home
  it('午後の区分を持たない学びのホームには午後の入口が無く、午後の取得も始めない', async () => {
    const calls = stubFetch(pmRoutes(), 'ip')
    screen = await openApp('ip', '/')
    await screen.until(() => screen!.text().length > 0, 'ホームが描かれない')
    await new Promise((r) => setTimeout(r, 50))
    expect(screen.controls(/午後/), '午後の区分を持たない学びのホームに午後の入口がある').toEqual([])
    expect(pmCalls(calls), '午後の区分を持たない学びで午後の取得を始めている').toEqual([])
  })

  // @covers REQ-718#no-guide-yet-with-cases
  it('解き方の教材がまだ無い分野を開くと、教材がまだ無いことが示され、事例の一覧は出典つきで示される', async () => {
    stubFetch(pmRoutes(), 'ap')
    screen = await openApp('ap', '/')
    await toField(screen, GUIDE_NETWORK.field.name)
    await screen.untilText(NETWORK_CASE.title)
    expect(screen.text(), '事例の出典が出ていない').toContain(NETWORK_CASE.citation)
    expect(screen.text(), '解き方の教材がまだ無いことが示されていない').toMatch(new RegExp(`解き方の教材[^。]*(${EMPTY_WORDS.source})`))
    expect(screen.text(), '他の分野の教材が出ている').not.toContain(GUIDE_SECURITY.guide.overview)
  })

  // @covers REQ-719#no-cases-distinct-from-loading
  it('事例がまだ無い分野では、取得の最中とは違う、事例がまだ無いことの表示になる', async () => {
    let release: () => void = () => {}
    const hold = new Promise<void>((r) => (release = r))
    stubFetch(pmRoutes((p) => (p === '/api/pm/fields/strategy' ? { hold, body: { field: { code: 'strategy', name: '経営戦略', required: false }, guide: null, cases: [] } } : undefined)), 'ap')
    screen = await openApp('ap', '/')
    await toField(screen, '経営戦略')
    const loading = screen.text()
    const emptyCases = new RegExp(`事例[^。]*(${EMPTY_WORDS.source})`)
    expect(loading, '取得の最中に事例が無いことが出ている').not.toMatch(emptyCases)
    release()
    await screen.until(() => emptyCases.test(screen!.text()), '事例がまだ無いことが示されない')
    expect(screen.text(), '取得の後の表示が取得の最中と同じ').not.toBe(loading)
  })

  // @covers REQ-723#fetch-failure-with-retry
  it('分野の一覧と分野の画面のそれぞれで、取得の失敗が読み直す手段とともに示され、読み直すと取得し直す', async () => {
    let listFails = true
    let fieldFails = true
    const calls = stubFetch(
      pmRoutes((p) => {
        if (p === '/api/pm/fields' && listFails) return { status: 500, body: { error: '午後の分野の一覧を今は取り出せません。' } }
        if (p === '/api/pm/fields/security' && fieldFails) return { fail: true }
        return undefined
      }),
      'ap',
    )
    screen = await openApp('ap', '/')
    await toPmFields(screen)
    await screen.until(() => screen!.controls(RETRY).length > 0, '分野の一覧の取得の失敗に読み直す手段が無い')
    expect(screen.text(), '分野の一覧が取れなかったのに分野が出ている').not.toContain(PM_FIELDS.fields[0].name)
    const before = calls.filter((c) => c.path === '/api/pm/fields').length
    listFails = false
    await screen.press(RETRY)
    await screen.untilText(PM_FIELDS.fields[0].name)
    expect(calls.filter((c) => c.path === '/api/pm/fields').length, '読み直しても分野の一覧を取得し直していない').toBeGreaterThan(before)

    await screen.press(PM_FIELDS.fields[0].name)
    await screen.until(() => screen!.controls(RETRY).length > 0, '分野の画面の取得の失敗に読み直す手段が無い')
    expect(screen.text(), '分野が取れなかったのに教材が出ている').not.toContain(GUIDE_SECURITY.guide.overview)
    const beforeField = calls.filter((c) => c.path === '/api/pm/fields/security').length
    fieldFails = false
    await screen.press(RETRY)
    await screen.untilText(GUIDE_SECURITY.guide.overview)
    expect(calls.filter((c) => c.path === '/api/pm/fields/security').length, '読み直しても分野を取得し直していない').toBeGreaterThan(beforeField)
  })

  // @covers REQ-717#guide-notation-rendered
  it('解き方の教材の本文の見出し・強調・箇条・番号・表は、記号が文字のまま出ずに描かれて示される', async () => {
    const n = notationOf('教材')
    const heading = '教材の読み方の見出し'
    const guide = { ...GUIDE_SECURITY, guide: { ...GUIDE_SECURITY.guide, body: `### ${heading}\n\n${n.md}` } }
    stubFetch(pmRoutes((p) => (p === '/api/pm/fields/security' ? { body: guide } : undefined)), 'ap')
    screen = await openApp('ap', '/')
    await toField(screen, GUIDE_SECURITY.field.name)
    await screen.untilText(n.strong)
    expect(screen.text(), '教材の見出しが画面に無い').toContain(heading)
    expect(screen.text(), '見出しの記号 ### が文字のまま出ている').not.toContain(`### ${heading}`)
    expect(screen.text(), '見出しの記号 # が文字のまま出ている').not.toMatch(new RegExp(`#\\s*${heading}`))
    expectNotationRendered(screen.host, n, '解き方の教材')
  })
})
