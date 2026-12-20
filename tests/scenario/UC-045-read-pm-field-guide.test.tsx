// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { CASE_NEW, CASE_OLD, GUIDE_SECURITY, PM_FIELDS, openApp, pmRoutes, stubFetch, type Screen } from '../client/UC-045_fixture'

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

function expectInOrder(text: string, words: string[], message: string) {
  let from = -1
  for (const w of words) {
    const at = text.indexOf(w, from + 1)
    expect(at, `${message}: 「${w}」が前の語より後ろに無い`).toBeGreaterThan(from)
    from = at
  }
}

describe('UC-045 午後の分野を選び、解き方の教材と事例の一覧を読む', () => {
  // @scenario UC-045
  it('学びのホームから午後に入り、分野を選んで、解き方の教材と出典つきの事例の一覧を見て、答える事例を選べる', async () => {
    stubFetch(pmRoutes(), 'ap')
    screen = await openApp('ap', '/')

    await screen.press(/午後/)
    await screen.untilText(PM_FIELDS.fields[0].name)
    const names = PM_FIELDS.fields.map((f) => f.name)
    expectInOrder(screen.text(), names, '午後の分野が登録簿の並びで出ていない')
    expect(screen.rowOf(names[0], names).textContent ?? '', '必須の分野に必須の印が無い').toContain('必須')
    expect(screen.rowOf(names[1], names).textContent ?? '', '必須でない分野に必須の印がある').not.toContain('必須')
    expect(screen.rowOf(names[0], names).textContent ?? '', '分野の事例の数が出ていない').toContain(String(PM_FIELDS.fields[0].caseCount))

    await screen.press(names[0])
    await screen.untilText(GUIDE_SECURITY.guide.overview)

    const t = screen.text()
    expect(t, '解き方の教材の本文が出ていない').toContain('設問を先に読み')
    expectInOrder(t, [CASE_NEW.title, CASE_OLD.title], '事例が実施の時期の新しい順に出ていない')
    expect(t, '事例の出典が出ていない').toContain(CASE_NEW.citation)
    expect(t, '事例の出典が出ていない').toContain(CASE_OLD.citation)
    const titles = [CASE_NEW.title, CASE_OLD.title]
    expect(screen.rowOf(CASE_OLD.title, titles).textContent ?? '', '原本から変えた事例に一部改変が無い').toContain('一部改変')
    expect(screen.rowOf(CASE_NEW.title, titles).textContent ?? '', '原本のままの事例に一部改変が付いている').not.toContain('一部改変')
    expect(screen.controls(CASE_NEW.title).length, '答える事例を選ぶ操作が無い').toBeGreaterThan(0)
  })
})
