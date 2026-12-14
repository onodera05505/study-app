// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, createElement as h, type ReactNode } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { Feedback } from '../../src/client/pages/Feedback'
import { annotateLastPage, setLastPage } from '../../src/client/lib/lastPage'

let container: HTMLElement
let root: Root

const text = () => container.textContent ?? ''

const THANKS = 'フィードバックありがとうございます。改善に活かします。'
const TYPED = 'この論点の説明が分かりにくいです。'

function stubApiCalls(replyOf: (url: string) => { status?: number; body: unknown }) {
  const calls: Array<{ url: string; init?: RequestInit }> = []
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    calls.push({ url: String(url), init })
    const { status = 200, body } = replyOf(String(url))
    return { ok: status < 400, status, text: async () => JSON.stringify(body), json: async () => body }
  })
  return calls
}

async function draw(node: ReactNode, entry: string) {
  await act(async () => {
    root.render(h(MemoryRouter, { initialEntries: [entry] }, node))
  })
}

function button(re: RegExp): HTMLButtonElement | null {
  return (
    [...container.querySelectorAll('button')].find((b) => re.test(b.textContent ?? '')) ?? null
  ) as HTMLButtonElement | null
}

function input(): HTMLTextAreaElement | HTMLInputElement | null {
  return (
    container.querySelector('textarea') ??
    container.querySelector<HTMLInputElement>('input[type="text"]')
  )
}

async function type(value: string) {
  const el = input()
  expect(el, '本文の入力欄が無い').not.toBeNull()
  const proto =
    el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype
  const setter = Object.getOwnPropertyDescriptor(proto, 'value')!.set!
  await act(async () => {
    setter.call(el!, value)
    el!.dispatchEvent(new Event('input', { bubbles: true }))
  })
}

async function chooseKindIfAny() {
  const radio = container.querySelector<HTMLInputElement>('input[type="radio"]')
  if (!radio) return
  await act(async () => {
    radio.click()
  })
}

async function send() {
  const btn = button(/送/)
  expect(btn, '送信のボタンが無い').not.toBeNull()
  await act(async () => {
    btn!.click()
  })
}

beforeAll(() => {
  ;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
})

beforeEach(() => {
  localStorage.clear()
  sessionStorage.clear()
})

afterEach(async () => {
  await act(async () => {
    root.render(null)
  })
  vi.unstubAllGlobals()
})

describe('フィードバックの送信（UC-010）', () => {
  // @covers REQ-152#attach-included
  it('本文と、直前に開いていた画面（パス・論点 ID）を送る', async () => {
    setLastPage({ path: '/topics/12', label: '学習の単位' })
    annotateLastPage({ topicId: 12, label: '学習の単位「LTV」' })
    const calls = stubApiCalls(() => ({ status: 201, body: { id: 'f-1' } }))

    await draw(h(Routes, null, h(Route, { path: '/feedback', element: h(Feedback) })), '/feedback')
    await chooseKindIfAny()
    await type(TYPED)
    await send()

    const call = calls.find((c) => c.url.includes('/feedback') && c.init?.method === 'POST')
    expect(call, 'POST /api/feedback が呼ばれていない').toBeTruthy()
    const raw = String(call!.init?.body)
    expect(raw).toContain(TYPED)
    const sent = JSON.parse(raw) as Record<string, unknown>
    expect(sent.page).toBe('/topics/12')
    expect(sent.topicId).toBe(12)
  })

  // @covers REQ-151#send-without-attachment
  it('直前に開いていた画面が無くても本文だけで送れる', async () => {
    const calls = stubApiCalls(() => ({ status: 201, body: { id: 'f-2' } }))

    await draw(h(Routes, null, h(Route, { path: '/feedback', element: h(Feedback) })), '/feedback')
    await chooseKindIfAny()
    await type(TYPED)
    await send()

    const call = calls.find((c) => c.url.includes('/feedback') && c.init?.method === 'POST')
    expect(call, '添える画面が無いと送れなくなっている').toBeTruthy()
    expect(String(call!.init?.body)).toContain(TYPED)
  })

  // @covers REQ-155#accepted-shows-thanks
  it('送信に成功すると受付文が出て、書いた本文は残らない', async () => {
    setLastPage({ path: '/topics/12', label: '学習の単位「LTV」' })
    stubApiCalls(() => ({ status: 201, body: { id: 'f-3' } }))

    await draw(h(Routes, null, h(Route, { path: '/feedback', element: h(Feedback) })), '/feedback')
    await chooseKindIfAny()
    await type(TYPED)
    await send()

    expect(text()).toContain(THANKS)
    expect(input()?.value ?? '').toBe('')
    expect(text()).not.toContain(TYPED)
  })
})
