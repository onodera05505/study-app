// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, createElement as h } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { MemoryRouter } from 'react-router-dom'

let container: HTMLElement | null = null
let root: Root | null = null

let appMod!: typeof import('../../src/client/App')
let apiMod!: typeof import('../../src/client/lib/api')
let versionMod!: typeof import('../../src/client/lib/version')

const text = () => container?.textContent ?? ''

type Stamp = { build: string; at: string }
const A: Stamp = { build: 'abc1234', at: '2026-09-28T00:00:00Z' }
const B: Stamp = { build: 'def5678', at: '2026-09-28T09:00:00Z' }

const NOTICE = '新しい版があります。'

const SSO_CONFIG = { sso: true, portal: 'https://manabiba.example', app: 'ip' }
const ME = {
  user: { id: 'u-1', name: '寺田テスト', role: 'MEMBER' },
  topics: { total: 0, understood: 0, partly: 0 },
  recentSessions: [],
  nextTopics: [],
  visits: { today: '2026-09-29', streak: 1, longest: 1, total: 1 },
}

type World = { stamp: Stamp; fields: unknown }

function apiBody(url: string, world: World): unknown {
  if (url.includes('/auth/config')) return SSO_CONFIG
  if (url.includes('/me')) return ME
  if (url.includes('/glossary')) return { glossary: [] }
  if (url.includes('/fields')) return world.fields
  if (url.includes('/categories')) return { categories: [] }
  if (url.includes('/exams')) return { exams: [] }
  if (url.includes('/sessions/current')) return { session: null }
  if (url.includes('/sessions')) return { sessions: [] }
  if (url.includes('/topics')) return { topics: [] }
  return {}
}

function stubFetch(world: World) {
  const urls: string[] = []
  vi.stubGlobal('fetch', async (url: string) => {
    const u = String(url)
    urls.push(u)
    const body = u.includes('version.json') ? world.stamp : apiBody(u, world)
    return { ok: true, status: 200, json: async () => body, text: async () => JSON.stringify(body) }
  })
  return {
    versionCalls: () => urls.filter((u) => u.includes('version.json')).length,
    fieldsCalls: () => urls.filter((u) => u.includes('/fields')).length,
  }
}

function jwtWith(payload: Record<string, unknown>): string {
  const b64 = (s: string) =>
    btoa(unescape(encodeURIComponent(s))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
  return `${b64('{"alg":"HS256"}')}.${b64(JSON.stringify(payload))}.sig`
}

async function start(world: World) {
  const stub = stubFetch(world)
  await loadModules()
  return stub
}

async function loadModules() {
  vi.resetModules()
  appMod = await import('../../src/client/App')
  apiMod = await import('../../src/client/lib/api')
  versionMod = await import('../../src/client/lib/version')
  apiMod.setToken(jwtWith({ sub: 'u-1', name: '寺田テスト', role: 'MEMBER' }))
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
    re.test((a.textContent ?? '').trim()),
  ) ?? null) as HTMLAnchorElement | null
}

function button(re: RegExp): HTMLButtonElement | null {
  return ([...(container?.querySelectorAll('button') ?? [])].find((b) =>
    re.test((b.textContent ?? '').trim()),
  ) ?? null) as HTMLButtonElement | null
}

async function click(el: Element) {
  await act(async () => {
    ;(el as HTMLElement).click()
  })
}

async function navigate(re: RegExp) {
  const nav = link(re)
  expect(nav, `上部メニューに ${re} のリンクが無い`).not.toBeNull()
  await click(nav!)
}

async function elapse(ms: number) {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms)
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
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('新しい版の帯（UC-016）', () => {
  // @covers REQ-229#on-navigate
  it('画面を移ったとき、版の印を取り直して覚えている印と見比べる', async () => {
    const world: World = { stamp: A, fields: { fields: [] } }
    const { versionCalls } = await start(world)
    await open('/')
    const before = versionCalls()
    expect(text()).not.toContain(NOTICE)

    world.stamp = B
    await navigate(/^学習$/)
    expect(versionCalls(), '画面を移っても版の印を取り直していない').toBeGreaterThan(before)
    expect(text(), '取り直した印を覚えている印と見比べていない').toContain(NOTICE)
  })

  // @covers REQ-230#interval-recheck
  it('画面を開いたまま見比べの間隔が過ぎると、版の印を取り直して覚えている印と見比べる', async () => {
    vi.useFakeTimers()
    const world: World = { stamp: A, fields: { fields: [] } }
    const { versionCalls } = await start(world)
    await open('/')
    const before = versionCalls()
    world.stamp = B

    await elapse(versionMod.CHECK_INTERVAL_MS)
    expect(versionCalls(), '間隔が過ぎても版の印を取り直していない').toBeGreaterThan(before)
    expect(text(), '取り直した印を覚えている印と見比べていない').toContain(NOTICE)
  })

  // @covers REQ-230#interval-length
  it('画面を開いてから決められた長さの直前までは取り直さず、その長さちょうどで取り直す', async () => {
    vi.useFakeTimers()
    const world: World = { stamp: A, fields: { fields: [] } }
    const { versionCalls } = await start(world)
    await open('/')
    const opened = versionCalls()

    await elapse(versionMod.CHECK_INTERVAL_MS - 1)
    expect(versionCalls(), '決められた長さの直前に取り直している').toBe(opened)

    await elapse(1)
    expect(versionCalls(), '決められた長さちょうどで取り直していない').toBeGreaterThan(opened)
  })

  // @covers REQ-234#notice-persists-across-navigation
  it('知らせが出たまま画面を移っても、読み直しを選ぶまで知らせは残る', async () => {
    const world: World = { stamp: A, fields: { fields: [] } }
    await start(world)
    await open('/')
    world.stamp = B
    await navigate(/^学習$/)
    expect(text()).toContain(NOTICE)

    world.stamp = A
    await navigate(/フィードバック/)
    expect(text(), '画面を移ると知らせが消える').toContain(NOTICE)
    expect(button(/^更新$/), '画面を移ると「更新」が消える').not.toBeNull()
  })

  // @covers REQ-235#stay-without-reload
  it('知らせが出たまま見比べの間隔が過ぎても、読み直しを選ばないかぎり画面を読み直さない', async () => {
    vi.useFakeTimers()
    const world: World = { stamp: A, fields: { fields: [] } }
    const { versionCalls } = await start(world)
    const reloads = countReloads()
    await open('/')
    world.stamp = B
    await navigate(/^学習$/)
    expect(text()).toContain(NOTICE)
    const shown = versionCalls()

    await elapse(versionMod.CHECK_INTERVAL_MS * 2)
    expect(versionCalls(), '知らせが出たあと間隔ごとの取り直しが止まっている').toBeGreaterThan(shown)
    expect(reloads.n, '読み直しを選んでいないのに読み直している').toBe(0)
    expect(text()).toContain(NOTICE)
  })

  // @covers REQ-236#drop-cached-aggregates
  it('読み直すと、読み直す前に画面が覚えていた集計は捨てられ、新しい版で取り直される', async () => {
    const OLD = { fields: [{ field: '前の版の集計' }] }
    const NEW = { fields: [{ field: '新しい版の集計' }] }
    const world: World = { stamp: A, fields: OLD }
    const { fieldsCalls } = await start(world)
    const reloads = countReloads()
    await open('/')
    expect(await apiMod.apiCached('/fields')).toEqual(OLD)
    const remembered = fieldsCalls()
    expect(await apiMod.apiCached('/fields')).toEqual(OLD)
    expect(fieldsCalls(), '集計を覚えていない').toBe(remembered)

    world.stamp = B
    world.fields = NEW
    await navigate(/^学習$/)
    const btn = button(/^更新$/)
    expect(btn, '帯の「更新」が出ていない').not.toBeNull()
    await click(btn!)
    expect(reloads.n).toBe(1)

    await teardown()
    await loadModules()
    await open('/')
    expect(await apiMod.apiCached('/fields'), '読み直す前の集計が残っている').toEqual(NEW)
    expect(fieldsCalls(), '読み直したあとに集計を取り直していない').toBeGreaterThan(remembered)
  })
})
