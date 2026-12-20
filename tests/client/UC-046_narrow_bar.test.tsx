// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ATTEMPT_SCORED, CASE_NEW, CASE_OLD, PM_CASE, openApp, pmRoutes, stubFetch, toAttemptsOf, type Screen } from './UC-045_fixture'
import { CASE, REVEAL, S1A, S2, act, attemptOf, closeScreen, openCaseScreen, resetStorage, settle, squash, stubBackend, trigger } from './UC-046_fixture'

type Mode = 'narrow' | 'wide'

const BODY_TOP = 400
const ITEMS_TOP = 2400
const NEAR = 300
const HEADER = 60
const BAR = 48
const TALL = 1500

const view = { mode: 'narrow' as Mode, scrollY: 0, bodyMark: '', promptMark: '' }

const widthOf = () => (view.mode === 'wide' ? 1440 : 390)

const rect = (top: number, height: number) =>
  ({ x: 0, y: top, top, left: 0, right: widthOf(), bottom: top + height, width: widthOf(), height, toJSON: () => ({}) }) as DOMRect

function holderOf(part: string): HTMLElement | null {
  if (!part) return null
  const all = [...document.body.querySelectorAll<HTMLElement>('*')].filter((el) => squash(el.textContent).includes(part))
  return all.find((el) => ![...el.children].some((c) => squash(c.textContent).includes(part))) ?? null
}

function paneOf(own: Element, other: Element): Element {
  let el = own
  while (el.parentElement && el.parentElement !== document.body && !el.parentElement.contains(other)) el = el.parentElement
  return el
}

function paneEls(): { body: Element; prompt: Element } | null {
  const a = holderOf(view.bodyMark)
  const b = holderOf(view.promptMark)
  if (!a || !b) return null
  return { body: paneOf(a, b), prompt: paneOf(b, a) }
}

function layoutOf(el: Element): DOMRect {
  const banner = document.querySelector('header, [role="banner"]')
  if (banner && (banner === el || banner.contains(el))) return rect(0, HEADER)
  const p = paneEls()
  if (!p) return rect(HEADER - view.scrollY, TALL)
  if (p.body.contains(el)) return rect(BODY_TOP - view.scrollY, ITEMS_TOP - BODY_TOP)
  if (p.prompt.contains(el)) return rect(ITEMS_TOP - view.scrollY, TALL)
  if (el.contains(p.body) && el.contains(p.prompt)) return rect(BODY_TOP - view.scrollY, ITEMS_TOP - BODY_TOP + TALL)
  if (el.compareDocumentPosition(p.body) & Node.DOCUMENT_POSITION_FOLLOWING) return rect(HEADER, BAR)
  return rect(ITEMS_TOP + TALL - view.scrollY, 100)
}

function widthAnswer(f: string): boolean | null {
  const m = f.match(/^\(\s*(min|max)-width\s*:/)
  if (m) return m[1] === 'min' ? view.mode === 'wide' : view.mode === 'narrow'
  const r = f.match(/^\(\s*width\s*(>=|<=|>|<)/)
  if (r) return r[1].startsWith('>') ? view.mode === 'wide' : view.mode === 'narrow'
  return null
}

function evalFeature(f: string): boolean {
  const w = widthAnswer(f)
  if (w !== null) return w
  if (/^\(\s*orientation\s*:\s*landscape\s*\)$/.test(f)) return view.mode === 'wide'
  if (/^\(\s*prefers-reduced-motion\s*:\s*no-preference\s*\)$/.test(f)) return true
  if (/^\(\s*hover\s*:\s*hover\s*\)$/.test(f) || /^\(\s*pointer\s*:\s*fine\s*\)$/.test(f)) return true
  return false
}

function evalQuery(q: string): boolean {
  return q.split(',').some((part) => {
    let s = part.trim()
    const neg = /^not\s+/i.test(s)
    s = s.replace(/^not\s+/i, '').replace(/^(only\s+)?(screen|all)\s*(and\s*)?/i, '')
    const ok = s === '' ? true : s.split(/\s+and\s+/i).every((f) => evalFeature(f.trim()))
    return neg ? !ok : ok
  })
}

type Listener = (e: MediaQueryListEvent) => void
type Mql = { query: string; last: boolean; listeners: Set<Listener>; self: MediaQueryList & { onchange: Listener | null } }
const mqls = new Set<Mql>()
const saved: Array<[object, string, PropertyDescriptor | undefined]> = []

type Move = { kind: 'into'; target: Element } | { kind: 'window'; y: number }
const moves: Move[] = []

function override(target: object, key: string, get: () => number) {
  saved.push([target, key, Object.getOwnPropertyDescriptor(target, key)])
  Object.defineProperty(target, key, { get, configurable: true })
}

function overrideValue(target: object, key: string, value: unknown) {
  saved.push([target, key, Object.getOwnPropertyDescriptor(target, key)])
  Object.defineProperty(target, key, { value, configurable: true, writable: true })
}

function yOf(args: unknown[], base: number): number | null {
  const [a, b] = args
  if (a && typeof a === 'object') {
    const top = (a as { top?: number }).top
    return typeof top === 'number' ? base + top : null
  }
  if (typeof b === 'number') return base + b
  return null
}

function scrollWindowTo(y: number) {
  view.scrollY = Math.max(0, y)
  document.documentElement.scrollTop = view.scrollY
  window.dispatchEvent(new Event('scroll'))
}

function installScreen(mode: Mode, marks: { body: string; prompt: string }) {
  Object.assign(view, { mode, scrollY: 0, bodyMark: marks.body, promptMark: marks.prompt })
  mqls.clear()
  moves.length = 0
  vi.stubGlobal('matchMedia', (query: string) => {
    const entry = { query, last: evalQuery(query), listeners: new Set<Listener>() } as Mql
    const self = {
      get matches() {
        return evalQuery(query)
      },
      media: query,
      onchange: null as Listener | null,
      addListener: (l: Listener) => entry.listeners.add(l),
      removeListener: (l: Listener) => entry.listeners.delete(l),
      addEventListener: (_t: string, l: Listener) => entry.listeners.add(l),
      removeEventListener: (_t: string, l: Listener) => entry.listeners.delete(l),
      dispatchEvent: () => false,
    }
    entry.self = self as unknown as Mql['self']
    mqls.add(entry)
    return self
  })
  override(window, 'innerWidth', widthOf)
  override(window, 'innerHeight', () => 800)
  override(window, 'scrollY', () => view.scrollY)
  override(window, 'pageYOffset', () => view.scrollY)
  override(document.documentElement, 'clientWidth', widthOf)
  override(document.documentElement, 'clientHeight', () => 800)
  overrideValue(Element.prototype, 'scrollIntoView', function (this: Element) {
    moves.push({ kind: 'into', target: this })
  })
  overrideValue(window, 'scrollTo', (...args: unknown[]) => {
    const y = yOf(args, 0)
    if (y !== null) {
      moves.push({ kind: 'window', y })
      scrollWindowTo(y)
    }
  })
  overrideValue(window, 'scroll', (...args: unknown[]) => {
    const y = yOf(args, 0)
    if (y !== null) {
      moves.push({ kind: 'window', y })
      scrollWindowTo(y)
    }
  })
  overrideValue(window, 'scrollBy', (...args: unknown[]) => {
    const y = yOf(args, view.scrollY)
    if (y !== null) {
      moves.push({ kind: 'window', y })
      scrollWindowTo(y)
    }
  })
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
    return layoutOf(this)
  })
}

function restoreWindow() {
  for (const [target, key, desc] of saved.reverse()) {
    if (desc) Object.defineProperty(target, key, desc)
    else delete (target as Record<string, unknown>)[key]
  }
  saved.length = 0
  mqls.clear()
  moves.length = 0
}

async function changeWidth(mode: Mode) {
  view.mode = mode
  await act(async () => {
    for (const m of mqls) {
      const now = evalQuery(m.query)
      if (now === m.last) continue
      m.last = now
      const e = { matches: now, media: m.query } as MediaQueryListEvent
      for (const l of [...m.listeners]) l(e)
      m.self.onchange?.(e)
    }
    window.dispatchEvent(new Event('resize'))
    await new Promise((r) => setTimeout(r, 20))
  })
  await settle()
}

function shown(el: Element): boolean {
  for (let n: Element | null = el; n && n !== document.body; n = n.parentElement) {
    if (n.hasAttribute('hidden') || n.hasAttribute('inert') || n.getAttribute('aria-hidden') === 'true') return false
    if (n instanceof HTMLElement && (n.style.display === 'none' || n.style.visibility === 'hidden')) return false
    const up = n.parentElement
    if (up instanceof HTMLDetailsElement && !up.open && n.tagName !== 'SUMMARY') return false
  }
  return true
}

const BAR_ROLES = 'button, [role="button"], [role="tab"], [role="radio"], [role="link"], a'

const labelOf = (el: Element) => squash(el.getAttribute('aria-label') ?? el.textContent)

function barItem(name: '本文' | '設問'): HTMLElement | null {
  return [...document.body.querySelectorAll<HTMLElement>(BAR_ROLES)].find((el) => labelOf(el) === name && shown(el)) ?? null
}

function expectBar(when: string) {
  expect(barItem('本文'), `${when}: 切り替えの帯の「本文」が示されていない`).not.toBeNull()
  expect(barItem('設問'), `${when}: 切り替えの帯の「設問」が示されていない`).not.toBeNull()
}

function expectNoBar(when: string) {
  expect(barItem('本文'), `${when}: 2 段の幅なのに切り替えの帯の「本文」が示されている`).toBeNull()
  expect(barItem('設問'), `${when}: 2 段の幅なのに切り替えの帯の「設問」が示されている`).toBeNull()
}

function expectOneColumnBodyFirst(when: string) {
  const a = holderOf(view.bodyMark)
  const b = holderOf(view.promptMark)
  expect(a, `${when}: 本文の「${view.bodyMark}」が画面に無い`).not.toBeNull()
  expect(b, `${when}: 設問の「${view.promptMark}」が画面に無い`).not.toBeNull()
  expect(shown(a!), `${when}: 本文が示されていない（切り替えは押していない）`).toBe(true)
  expect(shown(b!), `${when}: 設問が示されていない（切り替えは押していない）`).toBe(true)
  expect(paneOf(a!, b!).contains(b!), `${when}: 本文と設問が別の欄に分かれていない`).toBe(false)
  expect(a!.compareDocumentPosition(b!) & Node.DOCUMENT_POSITION_FOLLOWING, `${when}: 本文の欄が設問の欄より文書の並びで先にない`).toBeTruthy()
}

function aimOf(m: Move): 'body' | 'items' | null {
  const p = paneEls()
  if (!p) return null
  if (m.kind === 'into') {
    if (p.body.contains(m.target)) return 'body'
    if (p.prompt.contains(m.target)) return 'items'
    return null
  }
  if (Math.abs(m.y - BODY_TOP) <= NEAR) return 'body'
  if (Math.abs(m.y - ITEMS_TOP) <= NEAR) return 'items'
  return null
}

async function choose(name: '本文' | '設問') {
  const el = barItem(name)
  expect(el, `切り替えの帯の「${name}」が画面に無い`).not.toBeNull()
  moves.length = 0
  await act(async () => {
    el!.click()
    await new Promise((r) => setTimeout(r, 20))
  })
  await settle()
}

function expectMovedTo(aim: 'body' | 'items', what: string) {
  const aims = moves.map(aimOf)
  const own = aim === 'body' ? '本文' : '設問'
  const other = aim === 'body' ? '設問' : '本文'
  const seen = moves.map((m) => (m.kind === 'into' ? `scrollIntoView(<${m.target.tagName.toLowerCase()}>)` : `window→${m.y}`)).join(', ') || 'なし'
  expect(aims.includes(aim), `${what}: 読み位置が${own}の欄の頭へ移っていない（呼び出し: ${seen}）`).toBe(true)
  expect(aims.includes(aim === 'body' ? 'items' : 'body'), `${what}: 読み位置が${other}の欄へ移った（呼び出し: ${seen}）`).toBe(false)
}

const CASE_MARKS = { body: 'A 社は、会員向けの Web サイトを運営しており', prompt: CASE.items.find((i) => i.id === S2)!.prompt! }

async function openCase(mode: Mode) {
  installScreen(mode, CASE_MARKS)
  await openCaseScreen()
}

async function openAttemptFromCase(attempt: ReturnType<typeof attemptOf>, mark: string) {
  stubBackend(attempt)
  await openCase('narrow')
  const opener = trigger('readPmAttempt', /続き|取り組みを開/)
  expect(opener, '取り組みを開く操作が事例の画面に無い').not.toBeNull()
  await act(async () => {
    opener!.click()
  })
  await settle()
  if (mark) expect(squash(document.body.textContent), '前提: 開いた取り組みの画面でない').toContain(mark)
}

async function expectAttemptNarrow(when: string) {
  expectOneColumnBodyFirst(when)
  expectBar(when)
  await choose('設問')
  expectMovedTo('items', `${when}で帯の「設問」を選んだ後`)
  scrollWindowTo(ITEMS_TOP + 200)
  await settle()
  await choose('本文')
  expectMovedTo('body', `${when}で帯の「本文」を選んだ後`)
}

let screen: Screen | null = null

beforeEach(() => {
  resetStorage()
})

afterEach(async () => {
  if (screen) await screen.close()
  screen = null
  await closeScreen()
  restoreWindow()
})

describe('UC-046 狭い幅で本文と設問を 1 段に並べ、切り替えの帯で各欄の頭へ移る', () => {
  // @covers REQ-759#one-column-with-bar
  it('狭い幅で事例を開くと、切り替えを押さずに本文と設問が本文が先の順に 1 段に示され、切り替えの帯が示される', async () => {
    stubBackend()
    await openCase('narrow')
    expectOneColumnBodyFirst('狭い幅で事例を開いた時')
    expectBar('狭い幅で事例を開いた時')
  })

  // @covers REQ-759#no-bar-side-by-side
  it('2 段の幅で事例を開くと、切り替えの帯が示されない', async () => {
    stubBackend()
    await openCase('wide')
    expect(holderOf(CASE_MARKS.body), '前提: 本文が画面に無い').not.toBeNull()
    expect(holderOf(CASE_MARKS.prompt), '前提: 設問が画面に無い').not.toBeNull()
    expectNoBar('2 段の幅で事例を開いた時')
  })

  // @covers REQ-759#bar-follows-width-change
  it('2 段の幅で開いている間に狭い幅へまたぐと、切り替えの帯が示される', async () => {
    stubBackend()
    await openCase('wide')
    expectNoBar('2 段の幅で開いた時')
    await changeWidth('narrow')
    expectBar('狭い幅へまたいだ後')
    expectOneColumnBodyFirst('狭い幅へまたいだ後')
  })

  // @covers REQ-759#bar-follows-width-change
  it('狭い幅で開いている間に 2 段の幅へまたぐと、切り替えの帯が示されなくなる', async () => {
    stubBackend()
    await openCase('narrow')
    expectBar('狭い幅で開いた時')
    await changeWidth('wide')
    expectNoBar('2 段の幅へまたいだ後')
  })

  // @covers REQ-759#jump-to-items
  it('狭い幅で帯の「設問」を選ぶと、読み位置が設問の欄の頭へ移り、本文の欄へは移らない', async () => {
    stubBackend()
    await openCase('narrow')
    expect(view.scrollY, '前提: 読み位置が頭でない').toBe(0)
    await choose('設問')
    expectMovedTo('items', '帯の「設問」を選んだ後')
  })

  // @covers REQ-759#jump-to-body
  it('狭い幅で設問の側へ読み進めた後に帯の「本文」を選ぶと、読み位置が本文の欄の頭へ移り、設問の欄へは移らない', async () => {
    stubBackend()
    await openCase('narrow')
    scrollWindowTo(ITEMS_TOP + 200)
    await settle()
    await choose('本文')
    expectMovedTo('body', '設問の側へ読み進めた後に帯の「本文」を選んだ後')
  })

  // @covers REQ-759#attempt-screen-narrow
  it('答え中の取り組みを狭い幅で開くと、本文と設問が 1 段に並んで帯が示され、帯で選んだ欄の頭へ読み位置が移る', async () => {
    await openAttemptFromCase(attemptOf({ status: 'answering', savedAt: 1766200300, answers: [{ itemId: S1A, text: 'IPS' }] }), '')
    expect(document.body.querySelectorAll('textarea, input[type="text"], input:not([type])').length, '前提: 答え中の画面でない（午後の答えの欄が無い）').toBeGreaterThan(0)
    await expectAttemptNarrow('答え中の取り組み')
  })

  // @covers REQ-759#attempt-screen-narrow
  it('答えを出した後の取り組みを狭い幅で開くと、本文と設問が 1 段に並んで帯が示され、帯で選んだ欄の頭へ読み位置が移る', async () => {
    await openAttemptFromCase(
      attemptOf({
        status: 'revealed',
        savedAt: 1766200400,
        revealedAt: 1766200400,
        answers: [
          { itemId: S1A, text: 'WAF' },
          { itemId: S2, text: 'スクリプトを動かさないため' },
        ],
        reveal: REVEAL,
      }),
      REVEAL.items[1].answerExample.text,
    )
    await expectAttemptNarrow('答えを出した後の取り組み')
  })

  // @covers REQ-759#attempt-screen-narrow
  it('自己採点を終えた後の取り組みを狭い幅で開くと、本文と設問が 1 段に並んで帯が示され、帯で選んだ欄の頭へ読み位置が移る', async () => {
    const body = 'A 社は、会員向けの Web サイトを運営しており'
    const prompt = PM_CASE.items.find((i) => i.id === '2025r07a-pm01-s2')!.prompt!
    stubFetch(pmRoutes(), 'ap')
    installScreen('narrow', { body, prompt })
    screen = await openApp('ap', '/')
    await toAttemptsOf(screen, '情報セキュリティ', CASE_NEW.title, [CASE_NEW.title, CASE_OLD.title])
    await screen.untilText('自己採点を終えた')
    const row = screen.controlNear('自己採点を終えた', /./, ['答え中', '答えを出した'])
    if (!row) throw new Error('自己採点を終えた取り組みを開く操作が無い')
    await screen.click(row)
    await screen.untilText(ATTEMPT_SCORED.reveal.items[1].answerExample.text)
    await screen.until(() => holderOf(body) !== null && holderOf(prompt) !== null, '自己採点を終えた取り組みの画面に本文と設問が示されない')
    await expectAttemptNarrow('自己採点を終えた後の取り組み')
  })
})
