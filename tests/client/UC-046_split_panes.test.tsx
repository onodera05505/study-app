// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ATTEMPT_SCORED, CASE_NEW, CASE_OLD, PM_CASE, openApp, pmRoutes, stubFetch, toAttemptsOf, type Screen } from './UC-045_fixture'
import { CASE, REVEAL, S1A, S2, WORDS, act, attemptOf, closeScreen, enterAnswering, openCaseScreen, press, resetStorage, settle, squash, stubBackend, trigger, type, type Json } from './UC-046_fixture'

const WIDE = 1440
const PANE_TOP = 250
const TALL = 1500

const view = { vh: 900, header: 120, scrollY: 0, endTail: null as number | null, bodyMark: '', promptMark: '', citeMark: '' }

const rect = (top: number, height: number, width: number) =>
  ({ x: 0, y: top, top, left: 0, right: width, bottom: top + height, width, height, toJSON: () => ({}) }) as DOMRect

function inlinePx(el: Element): number | null {
  if (!(el instanceof HTMLElement)) return null
  const px = [el.style.height, el.style.maxHeight].map((v) => /^([\d.]+)px$/.exec(v.trim())).filter((m): m is RegExpExecArray => m !== null).map((m) => Number(m[1]))
  return px.length ? Math.min(...px) : null
}

function holderOf(part: string): HTMLElement | null {
  if (!part) return null
  const all = [...document.body.querySelectorAll<HTMLElement>('*')].filter((el) => squash(el.textContent).includes(part))
  return all.find((el) => ![...el.children].some((c) => squash(c.textContent).includes(part))) ?? null
}

function limitOf(part: Element): number {
  const px = boundedAncestors(part).map((b) => b.px)
  return px.length ? Math.min(...px) : TALL
}

function topAt(stuck: number, ...parts: Element[]): number {
  if (view.endTail === null) return stuck
  return Math.min(stuck, view.vh - view.endTail - Math.max(...parts.map(limitOf)))
}

function paneOf(own: Element, other: Element): Element {
  let el = own
  while (el.parentElement && el.parentElement !== document.body && !el.parentElement.contains(other)) el = el.parentElement
  return el
}

function layoutOf(el: Element): DOMRect {
  const height = inlinePx(el) ?? TALL
  const banner = document.querySelector('header, [role="banner"]')
  if (banner && (banner === el || banner.contains(el))) return rect(0, view.header, WIDE)
  const pageTop = view.header - view.scrollY
  const a = holderOf(view.bodyMark)
  const b = holderOf(view.promptMark)
  if (!a || !b) return rect(pageTop, height, WIDE)
  const pa = paneOf(a, b)
  const pb = paneOf(b, a)
  const stuck = Math.max(view.header, PANE_TOP - view.scrollY)
  if (pa.contains(el)) return rect(topAt(stuck, a), height, WIDE / 2)
  if (pb.contains(el)) return rect(topAt(stuck, b), height, WIDE / 2)
  if (el.contains(pa) && el.contains(pb)) {
    const cite = holderOf(view.citeMark)
    return cite && el.contains(cite) ? rect(pageTop, height, WIDE) : rect(topAt(stuck, a, b), height, WIDE)
  }
  if (el.compareDocumentPosition(pa) & Node.DOCUMENT_POSITION_FOLLOWING) return squash(el.textContent) ? rect(pageTop + 20, height, WIDE) : rect(PANE_TOP - view.scrollY, height, WIDE)
  return rect(PANE_TOP + TALL - view.scrollY, height, WIDE)
}

function evalFeature(f: string): boolean {
  const m = f.match(/^\(\s*(min|max)-width\s*:\s*([\d.]+)\s*(px|em|rem)?\s*\)$/)
  if (m) {
    const px = Number(m[2]) * (m[3] === 'em' || m[3] === 'rem' ? 16 : 1)
    return m[1] === 'min' ? WIDE >= px : WIDE <= px
  }
  const r = f.match(/^\(\s*width\s*(>=|<=|>|<)\s*([\d.]+)\s*(px|em|rem)?\s*\)$/)
  if (r) {
    const px = Number(r[2]) * (r[3] === 'em' || r[3] === 'rem' ? 16 : 1)
    return r[1] === '>=' ? WIDE >= px : r[1] === '<=' ? WIDE <= px : r[1] === '>' ? WIDE > px : WIDE < px
  }
  if (/^\(\s*orientation\s*:\s*landscape\s*\)$/.test(f)) return true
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

type Observer = { cb: ResizeObserverCallback; targets: Set<Element>; self: ResizeObserver }
const observers = new Set<Observer>()
const saved: Array<[object, string, PropertyDescriptor | undefined]> = []

function override(target: object, key: string, get: () => number) {
  saved.push([target, key, Object.getOwnPropertyDescriptor(target, key)])
  Object.defineProperty(target, key, { get, configurable: true })
}

function installWideScreen(marks: { body: string; prompt: string; cite: string }) {
  Object.assign(view, { vh: 900, header: 120, scrollY: 0, endTail: null, bodyMark: marks.body, promptMark: marks.prompt, citeMark: marks.cite })
  observers.clear()
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: evalQuery(query),
    media: query,
    onchange: null,
    addListener: () => {},
    removeListener: () => {},
    addEventListener: () => {},
    removeEventListener: () => {},
    dispatchEvent: () => false,
  }))
  vi.stubGlobal(
    'ResizeObserver',
    class {
      private entry: Observer
      constructor(cb: ResizeObserverCallback) {
        this.entry = { cb, targets: new Set(), self: this as unknown as ResizeObserver }
        observers.add(this.entry)
      }
      observe(t: Element) {
        this.entry.targets.add(t)
      }
      unobserve(t: Element) {
        this.entry.targets.delete(t)
      }
      disconnect() {
        this.entry.targets.clear()
        observers.delete(this.entry)
      }
    },
  )
  override(window, 'innerWidth', () => WIDE)
  override(window, 'innerHeight', () => view.vh)
  override(window, 'scrollY', () => view.scrollY)
  override(window, 'pageYOffset', () => view.scrollY)
  override(document.documentElement, 'clientHeight', () => view.vh)
  override(document.documentElement, 'clientWidth', () => WIDE)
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
  observers.clear()
}

async function relayout() {
  await act(async () => {
    document.documentElement.scrollTop = view.scrollY
    for (const o of observers) {
      const entries = [...o.targets].map((target) => {
        const r = target.getBoundingClientRect()
        const box = [{ blockSize: r.height, inlineSize: r.width }]
        return { target, contentRect: r, borderBoxSize: box, contentBoxSize: box, devicePixelContentBoxSize: box } as unknown as ResizeObserverEntry
      })
      o.cb(entries, o.self)
    }
    window.dispatchEvent(new Event('resize'))
    window.dispatchEvent(new Event('scroll'))
    document.dispatchEvent(new Event('scroll'))
    await new Promise((r) => setTimeout(r, 40))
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

function boundedAncestors(part: Element): Array<{ el: Element; px: number }> {
  const out: Array<{ el: Element; px: number }> = []
  for (let n: Element | null = part; n && n !== document.body; n = n.parentElement) {
    const px = inlinePx(n)
    if (px !== null) out.push({ el: n, px })
  }
  return out
}

function expectBottomInView(part: Element, what: string, when: string) {
  const bounded = boundedAncestors(part)
  expect(bounded.length, `${when}: ${what}を囲む欄に高さの上限（インラインの height / max-height の px）が無い`).toBeGreaterThan(0)
  for (const { el, px } of bounded) {
    const top = el.getBoundingClientRect().top
    expect(top + px, `${when}: ${what}を囲む欄の下の端（上の端 ${top} + 高さ ${px}）が画面の下の端 ${view.vh} を越えている`).toBeLessThanOrEqual(view.vh)
  }
}

function expectReachable(part: Element | null, what: string) {
  expect(part, `${what}が画面に無い`).not.toBeNull()
  expect(shown(part!), `${what}が隠れている`).toBe(true)
  const bounded = boundedAncestors(part!)
  expect(bounded.length, `${what}が、高さの上限（インラインの height / max-height の px）を持つ欄の中に無い`).toBeGreaterThan(0)
  for (const { px } of bounded) expect(px, `${what}を囲む欄の高さが 0`).toBeGreaterThan(0)
  expectBottomInView(part!, what, '欄を最後までスクロールした時')
}

function panes(): { body: HTMLElement; prompt: HTMLElement } {
  const body = holderOf(view.bodyMark)
  const prompt = holderOf(view.promptMark)
  expect(body, `本文の欄の「${view.bodyMark}」が画面に無い`).not.toBeNull()
  expect(prompt, `設問の欄の「${view.promptMark}」が画面に無い`).not.toBeNull()
  return { body: body!, prompt: prompt! }
}

function expectBothPanesShown(when: string) {
  const { body, prompt } = panes()
  expect(shown(body), `${when}: 本文の欄が示されていない（本文と設問の切り替えは押していない）`).toBe(true)
  expect(shown(prompt), `${when}: 設問の欄が示されていない（本文と設問の切り替えは押していない）`).toBe(true)
  expect(paneOf(body, prompt).contains(prompt), `${when}: 本文と設問が別の欄に分かれていない`).toBe(false)
}

function expectPanesInView(when: string) {
  const { body, prompt } = panes()
  expectBottomInView(body, '本文', when)
  expectBottomInView(prompt, '設問', when)
}

const P_HEAD = '〔現状のシステム〕'
const P_FIRST = 'A 社は、会員向けの Web サイトを運営しており、Web サーバの前段に検査の装置を置いている（図1）。'
const P_MIDDLE = Array.from({ length: 12 }, (_, i) => `会員の手続きの流れの説明の ${i + 1} 番目の段落。`)
const P_LAST = '対策は段階を分けて入れ、効果を確かめてから広げる。'
const PROMPT = CASE.items.find((i) => i.id === S2)!.prompt!
const FIG1 = CASE.figures[0]
const END_TABLE = { id: 'tbl9', label: '表9', image: null, tableMd: '| 機器 | 台数 |\n| --- | --- |\n| 予備の機器 | 末尾の 3 台 |', description: '本文で呼ばれない予備の機器の一覧' }

const longCase = (figures: Json[] = [FIG1]): Json => ({ ...CASE, body: [P_HEAD, P_FIRST, ...P_MIDDLE, P_LAST].join('\n\n'), figures })

async function openWideCase() {
  installWideScreen({ body: P_FIRST, prompt: PROMPT, cite: CASE.citation })
  await openCaseScreen()
  await relayout()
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

describe('UC-046 2 段の幅で本文と設問を左右に並べる', () => {
  // @covers REQ-758#panes-side-by-side
  it('2 段の幅で事例を開くと、本文と設問の切り替えを押さずに、本文の欄と設問の欄が両方とも示される', async () => {
    const b = stubBackend()
    b.case = longCase()
    await openWideCase()
    expectBothPanesShown('事例を開いた時')
  })

  // @covers REQ-758#pane-bottom-in-view-at-top
  it('読み位置 0 で欄の上の端がヘッダーの下の端から出典・題・リンクの分だけ下（画面の頭から約 250px）にあっても、本文と設問の各欄の下の端が画面の下の端を越えない', async () => {
    const b = stubBackend()
    b.case = longCase()
    await openWideCase()
    expect(view.scrollY, '前提: 読み位置 0 でない').toBe(0)
    expect(panes().body.getBoundingClientRect().top, '前提: 欄の上の端が画面の頭から約 250px でない').toBe(PANE_TOP)
    expectPanesInView('読み位置 0')
  })

  // @covers REQ-758#pane-bottom-in-view-after-change
  it('ページを下へ読み進めて欄がヘッダーの下に留まった後、ヘッダーが縮んだ後と戻った後、画面の高さが変わった後のどれでも、各欄の下の端が画面の下の端を越えない', async () => {
    const b = stubBackend()
    b.case = longCase()
    await openWideCase()
    for (const y of [100, 200, 400, 600]) {
      view.scrollY = y
      await relayout()
    }
    expect(panes().body.getBoundingClientRect().top, '前提: 欄がヘッダーの下に留まっていない').toBe(view.header)
    expectPanesInView('欄がヘッダーの下に留まった後')
    view.header = 64
    await relayout()
    expectPanesInView('ヘッダーが縮んだ後')
    view.header = 120
    await relayout()
    expectPanesInView('ヘッダーが戻った後')
    view.vh = 700
    await relayout()
    expectPanesInView('画面の高さが 900 から 700 に変わった後')
    view.vh = 1000
    await relayout()
    expectPanesInView('画面の高さが 700 から 1000 に変わった後')
  })

  // @covers REQ-758#pane-top-below-header-at-page-end
  it('ページを下の端まで繰り返し送った後（欄の上の端 −7・ヘッダーの下の端 57 の配置を含む）も、どの回でも各欄の高さの上限が「画面の高さ − ヘッダーの下の端」を越えず、前の回より伸びない', async () => {
    const b = stubBackend()
    b.case = longCase()
    await openWideCase()
    view.header = 57
    view.endTail = 64
    const before = { 本文: Infinity, 設問: Infinity }
    for (let round = 1; round <= 6; round++) {
      view.scrollY += 400
      await relayout()
      const { body, prompt } = panes()
      if (round === 1) expect(body.getBoundingClientRect().top, '前提: 欄の上の端がヘッダーの下の端より上に入った配置になっていない').toBeLessThan(view.header)
      for (const [what, part] of [['本文', body], ['設問', prompt]] as const) {
        const bounded = boundedAncestors(part)
        expect(bounded.length, `${round} 回目: ${what}を囲む欄に高さの上限（インラインの height / max-height の px）が無い`).toBeGreaterThan(0)
        const px = Math.min(...bounded.map((x) => x.px))
        expect(px, `${round} 回目: ${what}の欄の高さの上限 ${px} が「画面の高さ ${view.vh} − ヘッダーの下の端 ${view.header}」を越え、欄の上の端がヘッダーの下の端より上に入る`).toBeLessThanOrEqual(view.vh - view.header)
        expect(px, `${round} 回目: ${what}の欄の高さの上限が前の回 ${before[what]} より伸びた`).toBeLessThanOrEqual(before[what])
        before[what] = px
      }
    }
  })

  // @covers REQ-758#last-part-reachable
  it('本文の欄を最後までスクロールすると、最後の段落が、呼び名の出ない事例の図表があるときは末尾の事例の図表が、画面の中に見える', async () => {
    const b = stubBackend()
    b.case = longCase()
    await openWideCase()
    expectReachable(holderOf(P_LAST), '本文の欄の最後の段落')
    await closeScreen()
    restoreWindow()
    const c = stubBackend()
    c.case = longCase([FIG1, END_TABLE])
    await openWideCase()
    expectReachable(holderOf('末尾の 3 台'), '本文の欄の末尾の事例の図表')
  })

  // @covers REQ-758#last-part-reachable
  it('設問の欄を最後までスクロールすると、答え始める前の答え始める・答え中の答えを出す・答えを出した後の自己採点の記録が、画面の中に見える', async () => {
    const b = stubBackend()
    b.case = longCase()
    await openWideCase()
    expectReachable(trigger('startPmAttempt', WORDS.startPmAttempt), '答え始める前の「答え始める」')
    await enterAnswering()
    await relayout()
    expectReachable(trigger('revealPmAnswers', WORDS.revealPmAnswers), '答え中の「答えを出す」')
    await type(S1A, 'WAF')
    await type(S2, 'スクリプトを動かさないため')
    await press('revealPmAnswers')
    await relayout()
    expect(b.sent('revealPmAnswers').length, '前提: 答えを出していない').toBe(1)
    expectReachable(trigger('recordPmSelfScores', WORDS.recordPmSelfScores), '答えを出した後の自己採点の記録')
  })

  // @covers REQ-758#attempt-screen-in-view
  it('答えを出した後の取り組みを開いた画面で、本文と設問の欄が左右に並び、各欄の下の端が画面の下の端を越えない', async () => {
    const b = stubBackend(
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
    )
    b.case = longCase()
    await openWideCase()
    const opener = trigger('readPmAttempt', /続き|取り組みを開/)
    expect(opener, '答えを出した後の取り組みを開く操作が事例の画面に無い').not.toBeNull()
    await act(async () => {
      opener!.click()
    })
    await settle()
    await relayout()
    expect(squash(document.body.textContent), '前提: 答えを出した後の画面でない').toContain(REVEAL.items[1].answerExample.text)
    expectBothPanesShown('答えを出した後の取り組み')
    expectPanesInView('答えを出した後の取り組み')
  })

  // @covers REQ-758#attempt-screen-in-view
  it('自己採点を終えた後の取り組みを開いた画面で、本文と設問の欄が左右に並び、各欄の下の端が画面の下の端を越えない', async () => {
    const body = 'A 社は、会員向けの Web サイトを運営しており'
    const prompt = PM_CASE.items.find((i) => i.id === '2025r07a-pm01-s2')!.prompt!
    stubFetch(pmRoutes(), 'ap')
    installWideScreen({ body, prompt, cite: PM_CASE.citation })
    screen = await openApp('ap', '/')
    await toAttemptsOf(screen, '情報セキュリティ', CASE_NEW.title, [CASE_NEW.title, CASE_OLD.title])
    await screen.untilText('自己採点を終えた')
    const row = screen.controlNear('自己採点を終えた', /./, ['答え中', '答えを出した'])
    if (!row) throw new Error('自己採点を終えた取り組みを開く操作が無い')
    await screen.click(row)
    await screen.untilText(ATTEMPT_SCORED.reveal.items[1].answerExample.text)
    await screen.until(() => holderOf(body) !== null && holderOf(prompt) !== null, '自己採点を終えた取り組みの画面に本文と設問が示されない')
    await relayout()
    expectBothPanesShown('自己採点を終えた後の取り組み')
    expectPanesInView('自己採点を終えた後の取り組み')
  })
})
