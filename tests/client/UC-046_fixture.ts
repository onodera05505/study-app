import { readdirSync } from 'node:fs'
import { join } from 'node:path'
import type { Root } from 'react-dom/client'
import { expect, vi } from 'vitest'

export type Json = any
export type PmAnswer = { itemId: string; text: string }
export type PmDraft = { attemptId: string; answers: PmAnswer[]; savedAt: number }
type DraftLib = { getPmDraft: (attemptId: string) => PmDraft | null | Promise<PmDraft | null>; setPmDraft: (draft: PmDraft) => unknown }

export const CASE_ID = '2025r07a-pm01'
export const S1A = `${CASE_ID}-s1-a`
export const S2 = `${CASE_ID}-s2`
export const LEAVES = [S1A, S2]
export const ATTEMPT_ID = '0b6f2d3a-8c41-4e7a-9a52-6d1e0f3b7c24'
export const OTHER_ATTEMPT_ID = '5a1d8e2c-3f47-4b90-a6c8-1e2f7d9b0c35'
export const REASON = '通信が届かなかったため、もう一度お試しください'

export const CASE = {
  id: CASE_ID,
  exam: '2025r07a',
  examLabel: '令和7年度 秋期',
  number: 1,
  field: 'security',
  title: 'Web アプリケーションのセキュリティ対策',
  citation: '令和7年度 秋期 応用情報技術者試験 午後 問1',
  modified: false,
  body: '〔現状のシステム〕\n\nA 社は、会員向けの Web サイトを運営しており、Web サーバの前段に ［ a ］ を置いている（図1）。',
  figures: [{ id: 'fig1', label: '図1', image: '/figures/ap/pm/2025r07a-pm01-fig1.png', tableMd: null, description: '利用者の端末から Web サーバと DB サーバへの経路を示す構成図' }],
  items: [
    { id: `${CASE_ID}-s1`, parentId: null, level: 1, label: '設問1', prompt: '本文中の a に入れる適切な字句を答えよ。', answerForm: null, charLimit: null, choices: null, choose: null },
    { id: S1A, parentId: `${CASE_ID}-s1`, level: 2, label: 'a', prompt: null, answerForm: 'blank', charLimit: null, choices: null, choose: null },
    { id: S2, parentId: null, level: 1, label: '設問2', prompt: '下線①の対策の目的を 30 字以内で述べよ。', answerForm: 'text', charLimit: 30, choices: null, choose: null },
  ],
}

export const REVEAL = {
  items: [
    {
      itemId: S1A,
      answerExample: { text: 'WAF', alternatives: [] },
      points: [{ id: 'p1', text: 'Web アプリケーションの前段で通信を検査する仕組みの名前' }],
      explanation: { whereToRead: [{ heading: '現状のシステム' }, { figure: '図1' }], reasoning: '図1 の Web サーバの前段に置く機器を問うている。', pitfalls: ['IDS は検知だけで遮断しない。'], topics: [] },
    },
    {
      itemId: S2,
      answerExample: { text: '利用者のブラウザで不正なスクリプトが実行されることを防ぐため', alternatives: ['不正なスクリプトを利用者のブラウザで動かさないため'] },
      points: [
        { id: 'p1', text: 'ブラウザで実行される' },
        { id: 'p2', text: '不正なスクリプト' },
      ],
      explanation: { whereToRead: [{ heading: '現状のシステム' }], reasoning: '目的を問うているので、防ぎたい事を書く。', pitfalls: [], topics: [] },
    },
  ],
  caseReview: { intent: '情報セキュリティの基本的な対策の理解を問う。', review: '設問2 は対策と目的の対応が曖昧な答えが多かった。', source: '令和7年度 秋期 応用情報技術者試験 午後 問1 の出題趣旨と採点講評（要約）' },
}

export type Op = 'readPmCase' | 'startPmAttempt' | 'readPmAttempt' | 'savePmAnswers' | 'revealPmAnswers' | 'recordPmSelfScores'
export type Call = { op: Op | null; method: string; path: string; body: Json }

export type Backend = {
  attempt: Json | null
  case: Json
  reveal: Json
  calls: Call[]
  failing: Set<Op>
  refusing: Map<Op, { status: number; code: string }>
  clock: number
  sent: (op: Op) => Call[]
}

const json = (body: unknown, status = 200) => ({
  ok: status < 400,
  status,
  headers: new Headers({ 'Content-Type': 'application/json' }),
  text: async () => JSON.stringify(body),
  json: async () => body,
})

export function attemptOf(over: Partial<Json> = {}): Json {
  return { id: ATTEMPT_ID, caseId: CASE_ID, status: 'answering', startedAt: 1766200000, savedAt: null, revealedAt: null, scoredAt: null, answers: [], reveal: null, scores: null, tally: null, ...over }
}

function opOf(method: string, path: string): Op | null {
  if (method === 'GET' && /\/api\/pm\/cases\/[^/]+$/.test(path)) return 'readPmCase'
  if (method === 'POST' && /\/api\/pm\/cases\/[^/]+\/attempts$/.test(path)) return 'startPmAttempt'
  if (method === 'GET' && /\/api\/pm\/attempts\/[^/]+$/.test(path)) return 'readPmAttempt'
  if (method === 'PUT' && /\/api\/pm\/attempts\/[^/]+\/answers$/.test(path)) return 'savePmAnswers'
  if (method === 'POST' && /\/api\/pm\/attempts\/[^/]+\/reveal$/.test(path)) return 'revealPmAnswers'
  if (method === 'PUT' && /\/api\/pm\/attempts\/[^/]+\/scores$/.test(path)) return 'recordPmSelfScores'
  return null
}

const merge = (prev: PmAnswer[], sent: PmAnswer[]) => {
  const m = new Map(prev.map((a) => [a.itemId, a.text]))
  for (const a of sent) m.set(a.itemId, a.text)
  return [...m.entries()].map(([itemId, text]) => ({ itemId, text }))
}

export function stubBackend(initial: Json | null = null): Backend {
  const b: Backend = {
    attempt: initial,
    case: CASE,
    reveal: REVEAL,
    calls: [],
    failing: new Set(),
    refusing: new Map(),
    clock: 1766200500,
    sent: (op) => b.calls.filter((c) => c.op === op),
  }
  vi.stubGlobal('fetch', async (raw: string | URL | Request, init?: RequestInit) => {
    const url = new URL(String(raw instanceof Request ? raw.url : raw), 'http://localhost')
    const method = (init?.method ?? 'GET').toUpperCase()
    const body = init?.body ? JSON.parse(String(init.body)) : null
    const p = url.pathname
    const op = opOf(method, p)
    b.calls.push({ op, method, path: p, body })
    if (op && b.failing.has(op)) return json({ error: REASON, code: 'INTERNAL' }, 503)
    const refusal = op && b.refusing.get(op)
    if (refusal) return json({ error: '今の状態では受け付けません', code: refusal.code }, refusal.status)
    b.clock += 10
    switch (op) {
      case 'readPmCase':
        return json({ ...b.case, openAttemptId: b.attempt && b.attempt.status !== 'scored' ? b.attempt.id : null })
      case 'startPmAttempt':
        if (!b.attempt || b.attempt.status === 'scored') b.attempt = attemptOf({ startedAt: b.clock })
        return json(b.attempt)
      case 'readPmAttempt':
        return b.attempt ? json(b.attempt) : json({ error: '見つかりません', code: 'NOT_FOUND' }, 404)
      case 'savePmAnswers':
        b.attempt = { ...b.attempt, answers: merge(b.attempt.answers, body.answers), savedAt: b.clock }
        return json(b.attempt)
      case 'revealPmAnswers':
        b.attempt = { ...b.attempt, status: 'revealed', answers: merge(b.attempt.answers, body.answers), savedAt: b.clock, revealedAt: b.clock, reveal: b.reveal }
        return json(b.attempt)
      case 'recordPmSelfScores': {
        const scores = body.scores as Array<{ selfScore: number }>
        const tally = { good: scores.filter((s) => s.selfScore === 2).length, partial: scores.filter((s) => s.selfScore === 1).length, bad: scores.filter((s) => s.selfScore === 0).length }
        b.attempt = { ...b.attempt, status: 'scored', scoredAt: b.clock, scores: body.scores, tally }
        return json(b.attempt)
      }
      default:
        break
    }
    if (p.includes('version.json')) return json({ build: 'abc1234', at: '2026-12-20T00:00:00Z' })
    if (p.endsWith('/auth/config')) return json({ sso: true, portal: 'https://manabiba.example', app: 'ap' })
    if (p.endsWith('/me'))
      return json({ user: { id: '8a0f1d62-3c47-4b10-9f85-d2e6a1c70b33', name: '山田 太郎', role: 'MEMBER' }, topics: { total: 0, understood: 0, partly: 0 }, recentSessions: [], nextTopics: [], visits: { today: '2026-12-20', streak: 1, longest: 1, total: 1 } })
    if (p.endsWith('/glossary')) return json({ glossary: [] })
    return json({})
  })
  return b
}

let host: HTMLElement | null = null
let root: Root | null = null
let react: typeof import('react') | null = null

export async function act(body: () => unknown): Promise<void> {
  const r = react ?? (await import('react'))
  await r.act(async () => {
    await body()
  })
}

export const squash = (t: string | null | undefined) => (t ?? '').replace(/\s+/g, ' ').trim()
export const screenText = () => squash(host?.textContent)
export const hostEl = () => host!

export async function settle(rounds = 6) {
  for (let i = 0; i < rounds; i++) {
    await act(async () => {
      await new Promise((r) => setTimeout(r, 0))
    })
  }
}

export async function openCaseScreen(id = CASE_ID, beforeRender?: () => void) {
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
  vi.stubEnv('VITE_EXAM', 'ap')
  vi.resetModules()
  react = await import('react')
  const { createRoot } = await import('react-dom/client')
  const { MemoryRouter } = await import('react-router-dom')
  const api = await import('../../src/client/lib/api')
  api.setToken('token-for-uc046')
  const { App } = await import('../../src/client/App')
  beforeRender?.()
  host = document.createElement('div')
  document.body.appendChild(host)
  root = createRoot(host)
  const entry = `/pm/cases/${id}`
  window.history.replaceState({}, '', entry)
  const h = react.createElement
  await act(() => {
    root!.render(h(MemoryRouter, { initialEntries: [entry] }, h(App)))
  })
  await settle()
}

export async function closeScreen() {
  if (root) {
    await act(() => root!.unmount())
    host?.remove()
  }
  root = null
  react = null
  host = null
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
  vi.restoreAllMocks()
}

export const nameOf = (el: Element) => {
  const aria = el.getAttribute('aria-label')
  if (aria) return squash(aria)
  const labels = (el as HTMLInputElement).labels
  if (labels && labels.length) return squash([...labels].map((l) => l.textContent).join(' '))
  return squash(el.textContent)
}

export function trigger(op: Op, word: RegExp): HTMLElement | null {
  const byId = host!.querySelector<HTMLElement>(`[data-testid="${op}"]`)
  if (byId) return byId
  return [...host!.querySelectorAll<HTMLElement>('button, [role="button"]')].find((el) => word.test(nameOf(el))) ?? null
}

export const WORDS: Record<Op, RegExp> = {
  readPmCase: /事例/,
  startPmAttempt: /答え始める/,
  readPmAttempt: /取り組み/,
  savePmAnswers: /保存/,
  revealPmAnswers: /答えを出す/,
  recordPmSelfScores: /自己採点/,
}

export async function press(op: Op) {
  const el = trigger(op, WORDS[op])
  expect(el, `${op} の操作（${WORDS[op]}）が画面に無い`).not.toBeNull()
  expect((el as HTMLButtonElement).disabled ?? false, `${op} の操作を押せない`).toBe(false)
  await act(async () => {
    el!.click()
  })
  await settle()
}

export function answerInputs(): Array<HTMLTextAreaElement | HTMLInputElement> {
  const marked = [...host!.querySelectorAll<HTMLElement>('[data-testid="savePmAnswers.answers"]')].flatMap((el) =>
    el instanceof HTMLTextAreaElement || el instanceof HTMLInputElement ? [el] : [...el.querySelectorAll<HTMLTextAreaElement | HTMLInputElement>('textarea, input[type="text"], input:not([type])')],
  )
  if (marked.length > 0) return marked
  return [...host!.querySelectorAll<HTMLTextAreaElement | HTMLInputElement>('textarea, input[type="text"], input:not([type])')]
}

export function inputOf(itemId: string): HTMLTextAreaElement | HTMLInputElement {
  const inputs = answerInputs()
  expect(inputs.length, '設問の葉ごとの午後の答えの欄が画面に無い').toBe(LEAVES.length)
  return inputs[LEAVES.indexOf(itemId)]
}

export async function enterAnswering() {
  if (answerInputs().length === 0 && trigger('startPmAttempt', WORDS.startPmAttempt)) await press('startPmAttempt')
  expect(answerInputs().length, '答え始めても午後の答えの欄が出ない').toBe(LEAVES.length)
}

export async function type(itemId: string, value: string) {
  const el = inputOf(itemId)
  const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype
  const setter = Object.getOwnPropertyDescriptor(proto, 'value')!.set!
  await act(async () => {
    setter.call(el, value)
    el.dispatchEvent(new Event('input', { bubbles: true }))
  })
  await settle()
}

export function leafBox(itemId: string): HTMLElement {
  const input = inputOf(itemId)
  const others = answerInputs().filter((x) => x !== input)
  let el: HTMLElement = input
  while (el.parentElement && el.parentElement !== host && !others.some((o) => el.parentElement!.contains(o))) el = el.parentElement
  return el
}

export function leafBoxAfterReveal(itemId: string): HTMLElement {
  const marked = [...host!.querySelectorAll<HTMLElement>('[data-testid="recordPmSelfScores.scores"]')]
  if (marked.length === LEAVES.length) return marked[LEAVES.indexOf(itemId)]
  const own = REVEAL.items.find((i) => i.itemId === itemId)!.answerExample.text
  const others = REVEAL.items.filter((i) => i.itemId !== itemId).map((i) => i.answerExample.text)
  const holders = [...host!.querySelectorAll<HTMLElement>('*')].filter(
    (el) => squash(el.textContent).includes(own) && ![...el.children].some((c) => squash(c.textContent).includes(own)),
  )
  let el = holders[holders.length - 1]
  expect(el, `${itemId} の解答例が画面に無い`).toBeDefined()
  while (el.parentElement && el.parentElement !== host && !others.some((o) => squash(el.parentElement!.textContent).includes(o))) el = el.parentElement
  return el
}

const LIB_DIR = join(process.cwd(), 'src', 'client', 'lib')

export async function draftLib(): Promise<DraftLib> {
  for (const file of readdirSync(LIB_DIR).filter((f) => /\.tsx?$/.test(f)).sort()) {
    const mod = (await import(join(LIB_DIR, file))) as Partial<DraftLib>
    if (typeof mod.getPmDraft === 'function' && typeof mod.setPmDraft === 'function') return mod as DraftLib
  }
  throw new Error('src/client/lib/ に getPmDraft と setPmDraft を持つ export が無い')
}

export async function readDraft(attemptId = ATTEMPT_ID): Promise<PmDraft | null> {
  return (await (await draftLib()).getPmDraft(attemptId)) ?? null
}

export async function writeDraft(draft: PmDraft): Promise<void> {
  await (await draftLib()).setPmDraft(draft)
}

export function corruptStorageHolding(needle: string) {
  let hit = false
  for (const store of [localStorage, sessionStorage]) {
    for (let i = 0; i < store.length; i++) {
      const key = store.key(i)!
      if ((store.getItem(key) ?? '').includes(needle) || key.includes(needle)) {
        store.setItem(key, '{壊れた値')
        hit = true
      }
    }
  }
  expect(hit, `前提: ${needle} の答えの下書きが端末の記憶に無い`).toBe(true)
}

export function blockStorage(kind: 'read' | 'write' | 'both') {
  const kept = new Set<string>()
  for (const store of [localStorage, sessionStorage]) for (let i = 0; i < store.length; i++) kept.add(store.key(i)!)
  const real = { getItem: Storage.prototype.getItem, setItem: Storage.prototype.setItem, removeItem: Storage.prototype.removeItem }
  const refuse = () => {
    throw new DOMException('端末の記憶が使えない（前提）', 'SecurityError')
  }
  if (kind !== 'write')
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(function (this: Storage, key: string) {
      return kept.has(key) ? real.getItem.call(this, key) : refuse()
    })
  if (kind !== 'read') {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (this: Storage, key: string, value: string) {
      return kept.has(key) ? real.setItem.call(this, key, value) : refuse()
    })
    vi.spyOn(Storage.prototype, 'removeItem').mockImplementation(function (this: Storage, key: string) {
      return kept.has(key) ? real.removeItem.call(this, key) : refuse()
    })
  }
}

export function resetStorage() {
  localStorage.clear()
  sessionStorage.clear()
}
