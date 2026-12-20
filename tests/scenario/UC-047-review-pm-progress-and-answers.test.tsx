// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  ATTEMPTS,
  CASE_NEW,
  CASE_OLD,
  EXAMPLE_2,
  EXAMPLE_A,
  MY_ANSWER_2,
  MY_ANSWER_A,
  PM_FIELDS,
  POINT_A,
  openApp,
  pmRoutes,
  stubFetch,
  type Screen,
} from '../client/UC-045_fixture'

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

describe('UC-047 午後の進み具合を分野ごとに見て、過去の取り組みの答えと自己採点を見返す', () => {
  // @scenario UC-047
  it('午後の分野の一覧で進み具合を見て、分野の済みの事例から過去の取り組みを開き、午後の答えと自己採点と解答例を見返せる', async () => {
    stubFetch(pmRoutes(), 'ap')
    screen = await openApp('ap', '/')

    await screen.press(/午後/)
    await screen.untilText(PM_FIELDS.fields[0].name)
    const names = PM_FIELDS.fields.map((f) => f.name)
    const security = screen.rowOf(names[0], names).textContent ?? ''
    expect(security, '分野の事例の数が出ていない').toContain('3')
    expect(security, '自己採点を終えた事例の数が出ていない').toContain('1')
    expect(security, '○ の割合が出ていない').toMatch(/50\s*[%％]/)
    expect(screen.rowOf(names[1], names).textContent ?? '', '自己採点を終えた事例の無い分野に割合が出ている').not.toMatch(/\d\s*[%％]/)

    await screen.press(names[0])
    await screen.untilText(CASE_NEW.title)
    const titles = [CASE_NEW.title, CASE_OLD.title]
    expect(screen.rowOf(CASE_NEW.title, titles).textContent ?? '', '自己採点を終えた事例に済みの印が無い').toContain('済')
    expect(screen.rowOf(CASE_OLD.title, titles).textContent ?? '', '自己採点を終えていない事例に済みの印がある').not.toContain('済')

    const near = screen.controlNear(CASE_NEW.title, ATTEMPTS, titles)
    if (near) await screen.click(near)
    else {
      await screen.press(CASE_NEW.title)
      await screen.press(ATTEMPTS)
    }
    await screen.untilText('自己採点を終えた')
    const t = screen.text()
    expect(t.indexOf('自己採点を終えた'), '取り組みが新しい順に出ていない').toBeLessThan(t.indexOf('答え中'))

    const open = screen.controlNear('自己採点を終えた', /./, ['答え中'])
    if (!open) throw new Error('自己採点を終えた取り組みを開く操作が無い')
    await screen.click(open)
    await screen.untilText(EXAMPLE_2)

    const after = screen.text()
    expect(after, '午後の答えが出ていない').toContain(MY_ANSWER_A)
    expect(after, '午後の答えが出ていない').toContain(MY_ANSWER_2)
    expect(after, '自己採点の段が出ていない').toMatch(/×/)
    expect(after, '自己採点の段が出ていない').toMatch(/△/)
    expect(after, '解答例が出ていない').toContain(EXAMPLE_A)
    expect(after, '採点の観点が出ていない').toContain(POINT_A)
    expect(after, '解答例の見出しが無い').toContain('解答例')
    expect(after, '採点の観点の見出しが無い').toContain('採点の観点')
  })
})
