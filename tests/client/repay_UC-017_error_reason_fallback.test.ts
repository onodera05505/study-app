// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, createElement as h } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { Topics } from '../../src/client/pages/Topics'
import { invalidateCached } from '../../src/client/lib/api'

const MARKER = '目印の理由ここまで'

const REASONLESS: Array<{ label: string; response: () => Response; leaks: string[] }> = [
  {
    label: '本文に error の項目が無い（ほかの項目だけ）',
    response: () =>
      new Response(JSON.stringify({ detail: 'upstream-timeout-91c2' }), {
        status: 500,
        headers: { 'Content-Type': 'application/json' },
      }),
    leaks: ['upstream-timeout-91c2', 'detail'],
  },
  {
    label: '本文が中継機の HTML',
    response: () =>
      new Response('<html><body><h1>502 Bad Gateway</h1>cloudflare</body></html>', {
        status: 502,
        headers: { 'Content-Type': 'text/html' },
      }),
    leaks: ['Bad Gateway', 'cloudflare', '<html', '502'],
  },
  {
    label: '本文が空',
    response: () => new Response('', { status: 503 }),
    leaks: ['503', 'Service Unavailable'],
  },
]

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })

function stubApi(fieldsFailure: () => Response) {
  vi.stubGlobal('fetch', async (raw: string) => {
    const p = new URL(String(raw), 'http://localhost').pathname
    if (p.endsWith('/fields')) return fieldsFailure()
    if (p.endsWith('/categories')) return json({ categories: [] })
    if (p.endsWith('/topics')) return json({ structure: null, topics: [] })
    if (p.endsWith('/glossary')) return json({ glossary: [] })
    return json({})
  })
}

let container: HTMLElement
let root: Root

const text = () => (container.textContent ?? '').replace(/\s+/g, ' ')

async function drawWith(fieldsFailure: () => Response): Promise<string> {
  await act(async () => {
    root.render(null)
  })
  invalidateCached()
  stubApi(fieldsFailure)
  await act(async () => {
    root.render(
      h(MemoryRouter, { initialEntries: ['/topics'] }, h(Routes, null, h(Route, { path: '/topics', element: h(Topics) }))),
    )
  })
  return text()
}

function segments(): Set<string> {
  const out = new Set<string>()
  for (const el of container.querySelectorAll('*')) {
    const t = (el.textContent ?? '').replace(/\s+/g, ' ').trim()
    if (t !== '') out.add(t)
  }
  return out
}

const JAPANESE = /[ぁ-んァ-ヶ一-龥]/
const ONE_SENTENCE = /^[^。！？!?\n]*[。！？!?]?$/

beforeAll(() => {
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
})

beforeEach(() => {
  localStorage.clear()
  sessionStorage.clear()
  invalidateCached()
})

afterEach(async () => {
  await act(async () => {
    root.render(null)
  })
  vi.unstubAllGlobals()
})

describe('UC-017 学びとまなびばの要求の受け口を一様に守る', () => {
  // @covers REQ-261#fallback-on-screen
  it('失敗の応答の本文に理由が無ければ、日本語の 1 文が画面に出て、本文の中身は出ない', async () => {
    const marked = await drawWith(() => json({ error: MARKER }, 500))
    expect(marked, '失敗の理由を画面に出す画面になっていない（目印の理由が画面に出ていない）').toContain(MARKER)
    const markedSegments = segments()

    const problems: string[] = []
    const fallbacks: string[] = []
    for (const { label, response, leaks } of REASONLESS) {
      const shown = await drawWith(response)
      for (const leak of leaks) if (shown.includes(leak)) problems.push(`${label}: 本文の中身「${leak}」が画面に出ている`)
      const sentences = [...segments()]
        .filter((t) => !markedSegments.has(t))
        .filter((t) => JAPANESE.test(t) && ONE_SENTENCE.test(t))
        .sort()
      if (sentences.length === 0) problems.push(`${label}: 日本語の 1 文が出ていない（${shown}）`)
      fallbacks.push(JSON.stringify(sentences))
    }
    expect(problems).toEqual([])
    expect(new Set(fallbacks).size, '理由の無い失敗ごとに出る文が違う（同じ 1 文に倒れていない）').toBe(1)
  })
})
