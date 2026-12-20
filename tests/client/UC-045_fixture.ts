import { expect, vi } from 'vitest'

export type Json = any

export type Reply = { status?: number; body?: unknown; fail?: boolean; hold?: Promise<void> }
export type Route = (path: string, query: URLSearchParams, method: string) => Reply | undefined

export const ME = {
  user: { id: '8a0f1d62-3c47-4b10-9f85-d2e6a1c70b33', name: '山田 太郎', role: 'MEMBER' },
  topics: { total: 532, understood: 48, partly: 16 },
  recentSessions: [],
  nextTopics: [],
  visits: { today: '2026-12-20', streak: 4, longest: 11, total: 37 },
}

const EMPTY = { fields: [], categories: [], topics: [], exams: [], sessions: [], glossary: [], items: [], session: null, attempts: [] }

export const PM_FIELDS = {
  fields: [
    { code: 'security', name: '情報セキュリティ', required: true, caseCount: 3, scoredCaseCount: 1, goodRate: 0.5 },
    { code: 'strategy', name: '経営戦略', required: false, caseCount: 0, scoredCaseCount: 0, goodRate: null },
    { code: 'network', name: 'ネットワーク', required: false, caseCount: 1, scoredCaseCount: 0, goodRate: null },
  ],
}

export const CASE_NEW = {
  id: '2025r07a-pm01',
  exam: '2025r07a',
  examLabel: '令和7年度 秋期',
  number: 1,
  title: 'Web アプリケーションのセキュリティ対策',
  citation: '令和7年度 秋期 応用情報技術者試験 午後 問1',
  modified: false,
  scored: true,
}
export const CASE_OLD = {
  id: '2025r07h-pm01',
  exam: '2025r07h',
  examLabel: '令和7年度 春期',
  number: 1,
  title: 'マルウェア感染への対応',
  citation: '令和7年度 春期 応用情報技術者試験 午後 問1',
  modified: true,
  scored: false,
}

export const GUIDE_SECURITY = {
  field: { code: 'security', name: '情報セキュリティ', required: true },
  guide: {
    overview: '情報セキュリティの事例は、攻撃の筋道と対策の対応を本文から拾う問題です。',
    body: '### 読み方\n\n設問を先に読み、〔〕の見出しごとに本文を読む。',
  },
  cases: [CASE_NEW, CASE_OLD],
}
export const NETWORK_CASE = {
  id: '2025r07a-pm05',
  exam: '2025r07a',
  examLabel: '令和7年度 秋期',
  number: 5,
  title: '社内ネットワークの再構築',
  citation: '令和7年度 秋期 応用情報技術者試験 午後 問5',
  modified: false,
  scored: false,
}
export const GUIDE_NETWORK = { field: { code: 'network', name: 'ネットワーク', required: false }, guide: null, cases: [NETWORK_CASE] }
export const GUIDE_STRATEGY = { field: { code: 'strategy', name: '経営戦略', required: false }, guide: null, cases: [] }

export const PM_CASE = {
  id: '2025r07a-pm01',
  exam: '2025r07a',
  examLabel: '令和7年度 秋期',
  number: 1,
  field: 'security',
  title: 'Web アプリケーションのセキュリティ対策',
  citation: '令和7年度 秋期 応用情報技術者試験 午後 問1',
  modified: false,
  body: '〔現状のシステム〕\n\nA 社は、会員向けの Web サイトを運営しており、Web サーバの前段に ［ a ］ を置いている（図1）。',
  figures: [{ id: 'fig1', label: '図1', image: null, tableMd: '| 機器 | 役割 |\n| --- | --- |\n| Web サーバ | 会員向けの画面 |', description: '利用者の端末から Web サーバと DB サーバへの経路を示す構成図' }],
  items: [
    { id: '2025r07a-pm01-s1', parentId: null, level: 1, label: '設問1', prompt: '本文中の a に入れる適切な字句を答えよ。', answerForm: null, charLimit: null, choices: null, choose: null },
    { id: '2025r07a-pm01-s1-a', parentId: '2025r07a-pm01-s1', level: 2, label: 'a', prompt: null, answerForm: 'blank', charLimit: null, choices: null, choose: null },
    { id: '2025r07a-pm01-s2', parentId: null, level: 1, label: '設問2', prompt: '下線①の対策の目的を 30 字以内で述べよ。', answerForm: 'text', charLimit: 30, choices: null, choose: null },
  ],
  openAttemptId: null,
}

export const ATTEMPT_SCORED_ROW = {
  id: '5a1d8e2c-3f47-4b90-a6c8-1e2f7d9b0c35',
  caseId: '2025r07a-pm01',
  caseTitle: 'Web アプリケーションのセキュリティ対策',
  citation: '令和7年度 秋期 応用情報技術者試験 午後 問1',
  status: 'scored',
  startedAt: 1766200000,
  revealedAt: 1766201500,
  scoredAt: 1766201800,
  tally: { good: 1, partial: 1, bad: 0 },
}
export const ATTEMPT_ANSWERING_ROW = {
  id: '0b6f2d3a-8c41-4e7a-9a52-6d1e0f3b7c24',
  caseId: '2025r07a-pm01',
  caseTitle: 'Web アプリケーションのセキュリティ対策',
  citation: '令和7年度 秋期 応用情報技術者試験 午後 問1',
  status: 'answering',
  startedAt: 1766100000,
  revealedAt: null,
  scoredAt: null,
  tally: null,
}

export const MY_ANSWER_A = 'IPS'
export const MY_ANSWER_2 = 'スクリプトを利用者の画面で動かされないようにするため'
export const EXAMPLE_A = 'WAF'
export const EXAMPLE_2 = '利用者のブラウザで不正なスクリプトが実行されることを防ぐため'
export const EXAMPLE_2_ALT = '不正なスクリプトを利用者のブラウザで動かさないため'
export const POINT_A = 'Web アプリケーションの前段で通信を検査する仕組みの名前'
export const POINT_2_CHECKED = 'ブラウザで実行される'
export const POINT_2_OTHER = '不正なスクリプト'
export const REASONING_A = '図1 の Web サーバの前段に置く機器を問うている。'
export const PITFALL_A = 'IDS は検知だけで遮断しない。'
export const REVIEW_INTENT = '情報セキュリティの基本的な対策の理解を問う。'
export const REVIEW_SOURCE = '令和7年度 秋期 応用情報技術者試験 午後 問1 の出題趣旨と採点講評（要約）'

export const ATTEMPT_SCORED = {
  id: '5a1d8e2c-3f47-4b90-a6c8-1e2f7d9b0c35',
  caseId: '2025r07a-pm01',
  status: 'scored',
  startedAt: 1766200000,
  savedAt: 1766201500,
  revealedAt: 1766201500,
  scoredAt: 1766201800,
  answers: [
    { itemId: '2025r07a-pm01-s1-a', text: MY_ANSWER_A },
    { itemId: '2025r07a-pm01-s2', text: MY_ANSWER_2 },
  ],
  reveal: {
    items: [
      {
        itemId: '2025r07a-pm01-s1-a',
        answerExample: { text: EXAMPLE_A, alternatives: [] },
        points: [{ id: 'p1', text: POINT_A }],
        explanation: { whereToRead: [{ heading: '現状のシステム' }, { figure: '図1' }], reasoning: REASONING_A, pitfalls: [PITFALL_A], topics: [{ id: 412, term: 'ファイアウォール' }] },
      },
      {
        itemId: '2025r07a-pm01-s2',
        answerExample: { text: EXAMPLE_2, alternatives: [EXAMPLE_2_ALT] },
        points: [
          { id: 'p1', text: POINT_2_CHECKED },
          { id: 'p2', text: POINT_2_OTHER },
        ],
        explanation: null,
      },
    ],
    caseReview: { intent: REVIEW_INTENT, review: null, source: REVIEW_SOURCE },
  },
  scores: [
    { itemId: '2025r07a-pm01-s1-a', selfScore: 0, pointsChecked: [] },
    { itemId: '2025r07a-pm01-s2', selfScore: 1, pointsChecked: ['p1'] },
  ],
  tally: { good: 0, partial: 1, bad: 1 },
}

export function pmRoutes(over: Route = () => undefined): Route {
  return (path, query, method) => {
    const own = over(path, query, method)
    if (own) return own
    if (path === '/api/pm/fields') return { body: PM_FIELDS }
    if (path === '/api/pm/fields/security') return { body: GUIDE_SECURITY }
    if (path === '/api/pm/fields/network') return { body: GUIDE_NETWORK }
    if (path === '/api/pm/fields/strategy') return { body: GUIDE_STRATEGY }
    if (path === '/api/pm/attempts') {
      const caseId = query.get('caseId')
      const all = [ATTEMPT_SCORED_ROW, ATTEMPT_ANSWERING_ROW]
      return { body: { attempts: caseId ? all.filter((a) => a.caseId === caseId) : all } }
    }
    if (path === `/api/pm/attempts/${ATTEMPT_SCORED.id}`) return { body: ATTEMPT_SCORED }
    if (path === `/api/pm/cases/${PM_CASE.id}`) return { body: PM_CASE }
    return undefined
  }
}

export type Call = { method: string; path: string; query: URLSearchParams }

export function stubFetch(route: Route, learning: string): Call[] {
  const calls: Call[] = []
  vi.stubGlobal('fetch', async (raw: string | URL | Request, init?: RequestInit) => {
    const url = new URL(typeof raw === 'string' || raw instanceof URL ? String(raw) : raw.url, 'http://localhost')
    const method = (init?.method ?? (raw instanceof Request ? raw.method : 'GET')).toUpperCase()
    calls.push({ method, path: url.pathname, query: url.searchParams })
    const p = url.pathname
    let reply = route(p, url.searchParams, method)
    if (!reply) {
      if (p.includes('version.json')) reply = { body: { build: 'abc1234', at: '2026-12-20T00:00:00Z' } }
      else if (p.endsWith('/auth/config')) reply = { body: { sso: true, portal: 'https://manabiba.example', app: learning } }
      else if (p.endsWith('/me')) reply = { body: ME }
      else if (p.endsWith('/sessions/current')) reply = { body: { session: null } }
      else reply = { body: EMPTY }
    }
    if (reply.hold) await reply.hold
    if (reply.fail) throw new TypeError('Failed to fetch')
    const status = reply.status ?? 200
    return new Response(JSON.stringify(reply.body ?? {}), { status, headers: { 'Content-Type': 'application/json' } })
  })
  return calls
}

const squash = (t: string | null | undefined) => (t ?? '').replace(/\s+/g, ' ').trim()
const CONTROLS = 'button, [role="button"], [role="link"], [role="tab"], a, summary'

export type Screen = {
  host: HTMLElement
  text: () => string
  controls: (name: string | RegExp) => HTMLElement[]
  press: (name: string | RegExp) => Promise<void>
  click: (el: HTMLElement) => Promise<void>
  until: (pred: () => boolean, what: string, ms?: number) => Promise<void>
  untilText: (part: string | RegExp, ms?: number) => Promise<void>
  rowOf: (part: string, others: string[]) => HTMLElement
  controlNear: (part: string, name: string | RegExp, others: string[]) => HTMLElement | undefined
  close: () => Promise<void>
}

export const nameOf = (el: Element) => {
  const aria = el.getAttribute('aria-label')
  if (aria) return squash(aria)
  return squash(el.textContent)
}

export async function openApp(learning: string, entry = '/'): Promise<Screen> {
  vi.stubEnv('VITE_EXAM', learning)
  vi.resetModules()
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
  const React = await import('react')
  const { createRoot } = await import('react-dom/client')
  const { MemoryRouter } = await import('react-router-dom')
  const { App } = await import('../../src/client/App')
  const { setToken } = await import('../../src/client/lib/api')
  setToken('token-for-pm')
  const host = document.createElement('div')
  document.body.appendChild(host)
  const root = createRoot(host)
  window.history.replaceState({}, '', entry)
  await React.act(async () => {
    root.render(React.createElement(MemoryRouter, { initialEntries: [entry] }, React.createElement(App)))
  })
  const text = () => squash(host.textContent)
  const controls = (name: string | RegExp) =>
    [...host.querySelectorAll<HTMLElement>(CONTROLS)].filter((el) => (typeof name === 'string' ? nameOf(el).includes(name) : name.test(nameOf(el))))
  const click = async (el: HTMLElement) => {
    await React.act(async () => {
      el.click()
    })
  }
  const settle = async () => {
    await React.act(async () => {
      await new Promise((r) => setTimeout(r, 10))
    })
  }
  const until = async (pred: () => boolean, what: string, ms = 3000) => {
    const end = Date.now() + ms
    while (!pred()) {
      if (Date.now() > end) throw new Error(`${what}（画面: ${text().slice(0, 300)}）`)
      await settle()
    }
  }
  const press = async (name: string | RegExp) => {
    await until(() => controls(name).length > 0, `「${name}」の操作が画面に無い`)
    const els = controls(name)
    const exact = typeof name === 'string' ? els.find((el) => nameOf(el) === name) : undefined
    await click(exact ?? els[0])
    await settle()
  }
  const untilText = (part: string | RegExp, ms?: number) =>
    until(() => (typeof part === 'string' ? text().includes(part) : part.test(text())), `「${part}」が画面に出ない`, ms)
  const rowOf = (part: string, others: string[]) => {
    const leaves = [...host.querySelectorAll<HTMLElement>('*')].filter(
      (el) => squash(el.textContent).includes(part) && ![...el.children].some((c) => squash(c.textContent).includes(part)),
    )
    let el = leaves[leaves.length - 1]
    if (!el) throw new Error(`「${part}」が画面に無い`)
    while (el.parentElement && el.parentElement !== host) {
      const up = squash(el.parentElement.textContent)
      if (others.some((o) => o !== part && up.includes(o))) break
      el = el.parentElement
    }
    return el
  }
  const controlNear = (part: string, name: string | RegExp, others: string[]) => {
    const row = rowOf(part, others)
    const hit = (el: HTMLElement) => (typeof name === 'string' ? nameOf(el).includes(name) : name.test(nameOf(el)))
    const inside = [...row.querySelectorAll<HTMLElement>(CONTROLS)].filter(hit)
    if (inside.length) return inside[0]
    const up = row.closest<HTMLElement>(CONTROLS)
    return up && hit(up) ? up : undefined
  }
  const close = async () => {
    await React.act(async () => root.unmount())
    host.remove()
  }
  await settle()
  return { host, text, controls, press, click, until, untilText, rowOf, controlNear, close }
}

export const ATTEMPTS = /^(?!.*(始め|続け)).*取り組み/
export const RETRY = /再読み込み|読み直/
export const EMPTY_WORDS = /まだ|ありません|無い|ない/

export async function toPmFields(s: Screen): Promise<void> {
  await s.press(/午後/)
}

export async function toField(s: Screen, name: string): Promise<void> {
  await toPmFields(s)
  await s.press(name)
}

export async function toAttemptsOf(s: Screen, fieldName: string, caseTitle: string, others: string[]): Promise<void> {
  await toField(s, fieldName)
  await s.untilText(caseTitle)
  const near = s.controlNear(caseTitle, ATTEMPTS, others)
  if (near) {
    await s.click(near)
  } else {
    await s.press(caseTitle)
    await s.press(ATTEMPTS)
  }
}

export type Notation = { md: string; strong: string; bullets: string[]; numbered: string[]; cells: string[] }

export function notationOf(tag: string): Notation {
  const strong = `${tag}の要点`
  const bullets = [`${tag}の箇条その一`, `${tag}の箇条その二`]
  const numbered = [`${tag}の手順その一`, `${tag}の手順その二`]
  const cells = [`${tag}の列`, `${tag}の値`, `${tag}の行`, `${tag}の数`]
  const md = [
    `先に **${strong}** を押さえる。`,
    bullets.map((b) => `- ${b}`).join('\n'),
    numbered.map((n, i) => `${i + 1}. ${n}`).join('\n'),
    `| ${cells[0]} | ${cells[1]} |\n| --- | --- |\n| ${cells[2]} | ${cells[3]} |`,
  ].join('\n\n')
  return { md, strong, bullets, numbered, cells }
}

const EMPHASIS = 'strong, b, em, mark'

export function emphasized(host: HTMLElement, word: string): boolean {
  const holders = [...host.querySelectorAll<HTMLElement>('*')].filter((el) => squash(el.textContent).includes(word))
  return holders.some((el) => {
    if (el.closest(EMPHASIS)) return true
    const weight = (el.ownerDocument.defaultView?.getComputedStyle(el).fontWeight ?? '').trim()
    return weight === 'bold' || Number(weight) >= 600
  })
}

export function expectEmphasized(host: HTMLElement, word: string, where: string) {
  const raw = host.textContent ?? ''
  expect(squash(raw), `${where}: 「${word}」が画面に無い`).toContain(word)
  expect(raw, `${where}: 強調の記号 ** が文字のまま出ている`).not.toContain(`**${word}**`)
  expect(raw, `${where}: 強調の記号 ** が文字のまま出ている`).not.toContain('**')
  expect(emphasized(host, word), `${where}: 「${word}」が強調として示されていない`).toBe(true)
}

export function expectNotationRendered(host: HTMLElement, n: Notation, where: string) {
  expectEmphasized(host, n.strong, where)
  const text = squash(host.textContent)
  for (const b of n.bullets) {
    expect(text, `${where}: 箇条「${b}」が画面に無い`).toContain(b)
    expect(text, `${where}: 箇条の記号 - が文字のまま出ている`).not.toContain(`- ${b}`)
  }
  n.numbered.forEach((x, i) => {
    expect(text, `${where}: 番号の項目「${x}」が画面に無い`).toContain(x)
    expect(text, `${where}: 番号の記号 ${i + 1}. が文字のまま出ている`).not.toContain(`${i + 1}. ${x}`)
  })
  for (const c of n.cells) expect(text, `${where}: 表のセル「${c}」が画面に無い`).toContain(c)
  expect(text, `${where}: 表の記号 | が文字のまま出ている`).not.toContain(`| ${n.cells[0]}`)
  expect(text, `${where}: 表の区切り行が文字のまま出ている`).not.toMatch(/\|\s*-{3,}\s*\|/)
}

const MONOSPACE = 'code, kbd, samp, tt'

export function monospaced(host: HTMLElement, word: string): boolean {
  return [...host.querySelectorAll<HTMLElement>('*')].some((el) => {
    if (squash(el.textContent) !== word) return false
    if (el.matches(MONOSPACE) || el.closest(MONOSPACE)) return true
    const family = el.ownerDocument.defaultView?.getComputedStyle(el).fontFamily ?? ''
    return /monospace/i.test(family) || /monospace/i.test(el.style.fontFamily)
  })
}

export function expectInlineCode(host: HTMLElement, word: string, where: string) {
  const raw = host.textContent ?? ''
  expect(squash(raw), `${where}: 行内のコード「${word}」が画面に無い`).toContain(word)
  expect(raw, `${where}: 逆引用符が文字のまま出ている`).not.toContain(`\`${word}\``)
  expect(raw, `${where}: 逆引用符が文字のまま出ている`).not.toContain('`')
  expect(monospaced(host, word), `${where}: 行内のコード「${word}」が等幅の語として示されていない`).toBe(true)
}
