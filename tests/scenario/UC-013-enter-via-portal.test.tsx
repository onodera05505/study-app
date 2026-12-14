// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, createElement as h } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { MemoryRouter } from 'react-router-dom'
import { App } from '../../src/client/App'

const PORTAL = 'https://manabiba.example'
const APP_KEY = 'ip'
const CONFIG = { sso: true, portal: PORTAL, app: APP_KEY }

const CODE = 'one-time-code'
const NAME = '小野寺'

function jwt(payload: Record<string, unknown>): string {
  const b64 = (s: string) =>
    btoa(unescape(encodeURIComponent(s))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
  return `${b64('{"alg":"HS256"}')}.${b64(JSON.stringify(payload))}.sig`
}
const TOKEN = jwt({ sub: 'u-1', name: NAME, role: 'MEMBER' })

const ME = {
  user: { id: 'u-1', name: 'サーバの名前', role: 'MEMBER' },
  topics: { total: 0, understood: 0, partly: 0 },
  recentSessions: [],
  nextTopics: [],
  visits: { today: '2026-09-29', streak: 1, longest: 1, total: 1 },
}

type Call = { url: string; method: string; headers: Record<string, string>; body?: string }
let calls: Call[] = []

function stubServers() {
  calls = []
  vi.stubGlobal('fetch', async (raw: string, init?: RequestInit) => {
    const url = new URL(String(raw), 'http://localhost')
    calls.push({
      url: url.pathname + url.search,
      method: (init?.method ?? 'GET').toUpperCase(),
      headers: (init?.headers as Record<string, string> | undefined) ?? {},
      body: init?.body ? String(init.body) : undefined,
    })
    const p = url.pathname
    let body: unknown = {}
    if (p.includes('version.json')) body = { build: 'abc1234', at: '2026-09-28T00:00:00Z' }
    else if (p.endsWith('/auth/config')) body = CONFIG
    else if (p.endsWith('/auth/sso')) body = { token: TOKEN }
    else if (p.endsWith('/sessions/current')) body = { session: null }
    else if (p.endsWith('/me')) body = ME
    else if (p.endsWith('/glossary')) body = { glossary: [] }
    else if (p.endsWith('/fields')) body = { fields: [] }
    else if (p.endsWith('/categories')) body = { categories: [] }
    else if (p.endsWith('/exams')) body = { exams: [] }
    else if (p.endsWith('/topics')) body = { topics: [] }
    else if (p.endsWith('/sessions')) body = { sessions: [] }
    return { ok: true, status: 200, text: async () => JSON.stringify(body), json: async () => body }
  })
}

let host: HTMLElement
let root: Root | null = null

const anchors = () => [...host.querySelectorAll('a')] as HTMLAnchorElement[]
const passwordFields = () =>
  [...host.querySelectorAll('input')].filter((i) => i.getAttribute('type') === 'password')
const storedValues = (s: Storage) =>
  Array.from({ length: s.length }, (_, i) => s.getItem(s.key(i)!) ?? '')

async function open(entry: string) {
  if (root) {
    await act(async () => root!.unmount())
    host.remove()
  }
  host = document.createElement('div')
  document.body.appendChild(host)
  root = createRoot(host)
  window.history.replaceState({}, '', entry)
  await act(async () => {
    root!.render(h(MemoryRouter, { initialEntries: [entry] }, h(App)))
  })
}

beforeEach(() => {
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
  localStorage.clear()
  sessionStorage.clear()
  stubServers()
})

afterEach(async () => {
  if (root) {
    await act(async () => root!.unmount())
    host.remove()
    root = null
  }
  vi.unstubAllGlobals()
})

describe('UC-013 まなびばでログインして権限のある学びに入る', () => {
  // @scenario UC-013
  it('学び側を開く → まなびばへ誘導 → 戻ってきたコードを渡す → トークンを持って本人として通る', async () => {
    await open('/')
    expect(passwordFields(), 'SSO の環境なのにパスワードの入力欄がある').toHaveLength(0)
    const toPortal = anchors().find((a) => (a.getAttribute('href') ?? '').includes('/sso/start'))
    expect(toPortal, 'まなびばの /sso/start への導線が無い').toBeTruthy()
    expect(toPortal!.getAttribute('href')).toBe(`${PORTAL}/sso/start?app=${APP_KEY}`)

    await open(`/sso/callback?code=${CODE}`)
    const exchange = calls.filter((c) => c.url.startsWith('/api/auth/sso'))
    expect(exchange, '受け取ったコードを学び側サーバへ渡していない').toHaveLength(1)
    expect(exchange[0].method).toBe('POST')
    expect(exchange[0].body ?? '', '渡した本体にコードが入っていない').toContain(CODE)

    expect(storedValues(localStorage), 'トークンが端末に残っていない').toContain(TOKEN)

    const header = host.querySelector('header')
    expect(header, 'ヘッダー（header 要素）が無い').not.toBeNull()
    expect(header!.textContent ?? '', 'ヘッダーに本人の名前が出ていない').toContain(NAME)

    const after = calls.filter((c) => c.url.startsWith('/api/') && !c.url.startsWith('/api/auth/'))
    expect(after.length, 'ログインの後に API を呼んでいない').toBeGreaterThan(0)
    expect(
      after.some((c) => c.headers.Authorization === `Bearer ${TOKEN}`),
      'ログイン後の API 呼び出しに Authorization: Bearer が付いていない',
    ).toBe(true)
  })
})
