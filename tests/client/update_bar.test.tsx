// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, createElement as h } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { MemoryRouter } from 'react-router-dom'

let container: HTMLElement | null = null
let root: Root | null = null

let appMod!: typeof import('../../src/client/App')
let lastPageMod!: typeof import('../../src/client/lib/lastPage')

const text = () => container?.textContent ?? ''

type Stamp = { build: string; at: string }
const A: Stamp = { build: 'abc1234', at: '2026-09-28T00:00:00Z' }
const B: Stamp = { build: 'def5678', at: '2026-09-28T09:00:00Z' }

const SSO_CONFIG = { sso: true, portal: 'https://manabiba.example', app: 'ip' }
const ME = {
  user: { id: 'u-1', name: '寺田テスト', role: 'MEMBER' },
  topics: { total: 0, understood: 0, partly: 0 },
  recentSessions: [],
  nextTopics: [],
  visits: { today: '2026-09-29', streak: 1, longest: 1, total: 1 },
}

function apiBody(url: string): unknown {
  if (url.includes('/auth/config')) return SSO_CONFIG
  if (url.includes('/me')) return ME
  if (url.includes('/glossary')) return { glossary: [] }
  if (url.includes('/fields')) return { fields: [] }
  if (url.includes('/categories')) return { categories: [] }
  if (url.includes('/exams')) return { exams: [] }
  if (url.includes('/sessions/current')) return { session: null }
  if (url.includes('/sessions')) return { sessions: [] }
  if (url.includes('/topics')) return { topics: [] }
  return {}
}

function stubFetch(stamps: Stamp[]) {
  const urls: string[] = []
  let i = 0
  vi.stubGlobal('fetch', async (url: string) => {
    const u = String(url)
    urls.push(u)
    const body = u.includes('version.json') ? stamps[Math.min(i++, stamps.length - 1)] : apiBody(u)
    return { ok: true, status: 200, json: async () => body, text: async () => JSON.stringify(body) }
  })
  return { versionCalls: () => urls.filter((u) => u.includes('version.json')).length }
}

function jwtWith(payload: Record<string, unknown>): string {
  const b64 = (s: string) =>
    btoa(unescape(encodeURIComponent(s))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
  return `${b64('{"alg":"HS256"}')}.${b64(JSON.stringify(payload))}.sig`
}

async function start(stamps: Stamp[]) {
  const stub = stubFetch(stamps)
  vi.resetModules()
  appMod = await import('../../src/client/App')
  lastPageMod = await import('../../src/client/lib/lastPage')
  const { setToken } = await import('../../src/client/lib/api')
  setToken(jwtWith({ sub: 'u-1', name: '寺田テスト', role: 'MEMBER' }))
  return stub
}

async function teardown() {
  if (root) {
    const r = root
    root = null
    await act(async () => {
      r.unmount()
    })
  }
  container?.remove()
  container = null
}

async function open(entry: string) {
  await teardown()
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
  await act(async () => {
    root!.render(h(MemoryRouter, { initialEntries: [entry] }, h(appMod.App)))
  })
}

function link(re: RegExp): HTMLAnchorElement | null {
  return ([...(container?.querySelectorAll('a') ?? [])].find((a) =>
    re.test(a.textContent ?? ''),
  ) ?? null) as HTMLAnchorElement | null
}

function button(re: RegExp): HTMLButtonElement | null {
  return ([...(container?.querySelectorAll('button') ?? [])].find((b) =>
    re.test(b.textContent ?? ''),
  ) ?? null) as HTMLButtonElement | null
}

async function click(el: Element) {
  await act(async () => {
    ;(el as HTMLElement).click()
  })
}

function countReloads(): { n: number } {
  const state = { n: 0 }
  const reload = () => {
    state.n++
  }
  const fake = {
    href: 'http://localhost/',
    origin: 'http://localhost',
    pathname: '/',
    search: '',
    hash: '',
    reload,
    assign: () => {},
    replace: () => {},
    toString: () => 'http://localhost/',
  }
  vi.stubGlobal('location', fake)
  try {
    Object.defineProperty(window, 'location', { configurable: true, writable: true, value: fake })
  } catch {
    try {
      vi.spyOn(window.location, 'reload').mockImplementation(reload)
    } catch {
    }
  }
  return state
}

beforeAll(() => {
  ;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true
})

beforeEach(() => {
  localStorage.clear()
  sessionStorage.clear()
})

afterEach(async () => {
  await teardown()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('直前に開いていた画面の記録（UC-010）', () => {
  // @covers REQ-147#keep-remembered
  it('移った先の画面を記録し、フィードバックの画面自身は記録しない', async () => {
    await start([A])
    await open('/topics')
    expect(lastPageMod.getLastPage()?.path).toBe('/topics')

    await open('/feedback')
    expect(lastPageMod.getLastPage()?.path).toBe('/topics')
  })
})

describe('上部メニューのフィードバック（UC-010）', () => {
  // @covers REQ-150#from-any-screen
  it('上部メニューの「フィードバック」からフィードバックの画面へ行ける', async () => {
    await start([A])
    await open('/')
    const nav = link(/フィードバック/)
    expect(nav, '上部メニューに「フィードバック」が無い').not.toBeNull()
    expect(nav!.getAttribute('href')).toBe('/feedback')

    await click(nav!)
    expect(container!.querySelector('textarea'), 'フィードバックの画面が描かれていない').not.toBeNull()
    expect(text()).toContain('フィードバック')
  })
})

describe('新しい版の帯（UC-016）', () => {
  // @covers REQ-228#no-compare-on-open
  it('開いた時点では見比べず、画面を移るたびに見比べる', async () => {
    const { versionCalls } = await start([A, B])
    await open('/')
    expect(versionCalls(), '開いた時点で版の印を見比べている（最初の印の 1 回だけのはず）').toBe(1)
    expect(text(), '開いた時点で帯が出ている').not.toContain('新しい版があります')

    const nav = link(/フィードバック/)
    expect(nav).not.toBeNull()
    await click(nav!)
    expect(versionCalls(), '画面を移っても版の印を見比べていない').toBeGreaterThan(1)
  })

  // @covers REQ-231#same-stamp
  it('版が変わっていなければ帯を出さない', async () => {
    await start([A])
    await open('/')
    const nav = link(/フィードバック/)
    if (nav) await click(nav)
    expect(text()).not.toContain('新しい版があります')
    expect(button(/^更新$/)).toBeNull()
  })

  // @covers REQ-231#changed-stamp
  it('版が変わっていれば「新しい版があります。」の帯と「更新」を出す', async () => {
    await start([A, B])
    await open('/')
    const nav = link(/フィードバック/)
    expect(nav).not.toBeNull()
    await click(nav!)
    expect(text()).toContain('新しい版があります。')
    expect(button(/^更新$/), '「更新」のボタンが無い').not.toBeNull()
  })

  // @covers REQ-236#reload-on-choice
  it('「更新」を押したときだけ読み直す', async () => {
    await start([A, B])
    const reloads = countReloads()
    await open('/')
    const nav = link(/フィードバック/)
    expect(nav).not.toBeNull()
    await click(nav!)
    const btn = button(/^更新$/)
    expect(btn, '帯の「更新」が出ていない').not.toBeNull()
    expect(reloads.n).toBe(0)

    await click(btn!)
    expect(reloads.n).toBe(1)
  })
})
