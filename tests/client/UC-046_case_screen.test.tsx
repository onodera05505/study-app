// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { expectNotationRendered, notationOf } from './UC-045_fixture'
import { CASE, REVEAL, S1A, S2, act, attemptOf, closeScreen, enterAnswering, hostEl, leafBoxAfterReveal, nameOf, openCaseScreen, press, resetStorage, settle, squash, stubBackend, trigger, type, WORDS, type Json } from './UC-046_fixture'

const flat = (t: string) => t.replace(/\s+/g, '')

function readingText(): string {
  const parts: string[] = []
  const walk = (node: Node) => {
    if (node.nodeType === Node.TEXT_NODE) parts.push(node.nodeValue ?? '')
    else if (node instanceof HTMLImageElement) parts.push(node.alt ?? '')
    node.childNodes.forEach(walk)
  }
  walk(hostEl())
  return flat(parts.join(''))
}

const paragraphsOf = (body: string) =>
  body
    .split(/\n\s*\n/)
    .map((p) => p.trim())
    .filter((p) => p !== '')

function spanOf(text: string, needle: string, what: string): { start: number; end: number } {
  const n = flat(needle)
  const start = text.indexOf(n)
  expect(start, `${what}が画面に無い: ${needle}`).toBeGreaterThanOrEqual(0)
  return { start, end: start + n.length }
}

type Fig = { id: string; label: string; image: string | null; tableMd: string | null; description: string }

const lastRow = (tableMd: string) =>
  tableMd
    .trim()
    .split('\n')
    .pop()!
    .split('|')
    .map((c) => c.trim())
    .filter((c) => c !== '')
    .join('')

function figureAt(text: string, f: Fig): number {
  if (f.tableMd) return spanOf(text, lastRow(f.tableMd), `事例の図表 ${f.id} の文字の表`).start
  return spanOf(text, f.description, `事例の図表 ${f.id} の画像の代わりの文`).start
}

function shown(el: Element): boolean {
  for (let n: Element | null = el; n && n !== hostEl().parentElement; n = n.parentElement) {
    if (n.hasAttribute('hidden') || n.getAttribute('aria-hidden') === 'true') return false
    if (n instanceof HTMLElement && n.style.display === 'none') return false
    const up = n.parentElement
    if (up instanceof HTMLDetailsElement && !up.open && n.tagName !== 'SUMMARY') return false
  }
  return true
}

function shownText(): string {
  const parts: string[] = []
  const walk = (node: Node) => {
    if (node.nodeType === Node.TEXT_NODE) {
      if (node.parentElement && shown(node.parentElement)) parts.push(node.nodeValue ?? '')
      return
    }
    node.childNodes.forEach(walk)
  }
  walk(hostEl())
  return squash(parts.join(' '))
}

const shownImages = (src: string) => [...hostEl().querySelectorAll('img')].filter((i) => (i.getAttribute('src') ?? '').includes(src) && shown(i))

function holderOf(part: string): HTMLElement {
  const all = [...hostEl().querySelectorAll<HTMLElement>('*')].filter((el) => squash(el.textContent).includes(part))
  const leaf = all.find((el) => ![...el.children].some((c) => squash(c.textContent).includes(part)))
  expect(leaf, `「${part}」が画面に無い`).toBeDefined()
  return leaf!
}

const CONTROLS = 'button, summary, [role="button"]'

function controlNear(anchor: Element, name: RegExp, what: string): HTMLElement {
  for (let el: Element | null = anchor; el && el !== hostEl().parentElement; el = el.parentElement) {
    const hit = [...el.querySelectorAll<HTMLElement>(CONTROLS)].find((c) => shown(c) && name.test(nameOf(c)))
    if (hit) return hit
  }
  throw new Error(`${what}を開く操作が画面に無い（${name}）`)
}

async function open(control: HTMLElement) {
  await act(async () => {
    control.click()
  })
  await settle()
}

function expectBetween(text: string, figs: Fig[], after: string, before: string | null) {
  const a = spanOf(text, after, '本文の段落')
  const b = before === null ? null : spanOf(text, before, '本文の段落')
  let prev = a.end
  for (const f of figs) {
    const at = figureAt(text, f)
    expect(at, `${f.id} が、呼び名が最初に出る段落「${after}」より前に示されている`).toBeGreaterThanOrEqual(a.end)
    if (b) expect(at, `${f.id} が、呼び名が最初に出る段落の次の段落「${before}」より後に示されている`).toBeLessThan(b.start)
    expect(at, `${f.id} が、並びの順に続いていない`).toBeGreaterThanOrEqual(prev)
    prev = at
  }
  const first = figureAt(text, figs[0])
  expect(text.slice(a.end, first), `${figs[0].id} の呼び名（${figs[0].label}）が段落の後に示されていない`).toContain(flat(figs[0].label))
}

const FIG1: Fig = { id: 'fig1', label: '図1', image: '/figures/ap/pm/2025r07a-pm01-fig1.png', tableMd: null, description: '利用者の端末から Web サーバと DB サーバへの経路を示す構成図' }
const TBL1: Fig = { id: 'tbl1', label: '表1', image: null, tableMd: '| 対策 | 目的 |\n| --- | --- |\n| 入力値の検査 | 不正な入力を防ぐ |', description: '検討した対策と目的の一覧' }
const FIG2: Fig = { id: 'fig2', label: '図2', image: '/figures/ap/pm/2025r07a-pm01-fig2.png', tableMd: null, description: 'ログインまでの接続の流れを示す前半の流れ図' }
const FIG2_2: Fig = { id: 'fig2_2', label: '図2', image: '/figures/ap/pm/2025r07a-pm01-fig2_2.png', tableMd: null, description: 'ログインの後の接続の流れを示す後半の流れ図' }
const FIG3: Fig = { id: 'fig3', label: '図3', image: '/figures/ap/pm/2025r07a-pm01-fig3.png', tableMd: null, description: '本文で呼ばれない予備の配置図' }
const TBL2: Fig = { id: 'tbl2', label: '表2', image: null, tableMd: '| 機器 | 台数 |\n| --- | --- |\n| サーバ | 2 |', description: '本文で呼ばれない機器の台数の一覧' }

const P_FIG1 = 'A 社の会員向けサイトの構成を図1 に示す。'
const P_FIG1_AGAIN = '会員は端末から Web サーバに接続する。図1 の経路のうち前段の装置を見直す。'
const P_TBL1 = '対策の一覧を表1 にまとめた。'
const P_FIG2 = '接続の流れを図2 に示す。'
const P_LAST = '対策は段階を分けて入れる。'

const caseWith = (body: string, figures: Fig[]): Json => ({ ...CASE, body, figures })

beforeEach(() => {
  resetStorage()
})

afterEach(closeScreen)

describe('UC-046 事例の図表を示す位置', () => {
  // @covers REQ-724#figure-after-first-mention
  it('事例の図表は、本文でその呼び名が最初に出る段落の後・次の段落の前に示され、ページをまたぐ同じ呼び名の図表は並びの順に続く', async () => {
    const b = stubBackend()
    const body = ['〔現状のシステム〕', P_FIG1, P_FIG1_AGAIN, '〔対策の検討〕', P_TBL1, P_FIG2, P_LAST].join('\n\n')
    expect(paragraphsOf(body).length).toBe(7)
    b.case = caseWith(body, [FIG1, TBL1, FIG2, FIG2_2])
    await openCaseScreen()
    const text = readingText()
    expectBetween(text, [FIG1], P_FIG1, P_FIG1_AGAIN)
    expectBetween(text, [TBL1], P_TBL1, P_FIG2)
    expectBetween(text, [FIG2, FIG2_2], P_FIG2, P_LAST)
  })

  // @covers REQ-724#unmentioned-figure-at-end
  it('どの段落にも呼び名が出ない事例の図表は、本文の最後の段落の後に並びの順にまとめて示される', async () => {
    const b = stubBackend()
    const body = ['〔現状のシステム〕', P_FIG1, P_FIG1_AGAIN, '〔対策の検討〕', P_LAST].join('\n\n')
    b.case = caseWith(body, [FIG3, FIG1, TBL2])
    await openCaseScreen()
    const text = readingText()
    expectBetween(text, [FIG1], P_FIG1, P_FIG1_AGAIN)
    const last = spanOf(text, P_LAST, '本文の最後の段落')
    const fig3 = figureAt(text, FIG3)
    const tbl2 = figureAt(text, TBL2)
    expect(fig3, '呼び名の出ない図3 が本文の末尾より前に示されている').toBeGreaterThanOrEqual(last.end)
    expect(tbl2, '呼び名の出ない表2 が本文の末尾より前に示されている').toBeGreaterThanOrEqual(last.end)
    expect(fig3, '呼び名の出ない図表が並びの順でない').toBeLessThan(tbl2)
    expect(figureAt(text, FIG1), '呼び名の出る図1 が本文の末尾に回された').toBeLessThan(last.start)
  })
})

describe('UC-046 事例の本文と事例の図表の示し方', () => {
  // @covers REQ-724#body-notation-rendered
  it('事例の本文の強調・箇条・番号・表は、記号が文字のまま出ずに描かれて示される', async () => {
    const b = stubBackend()
    const n = notationOf('本文')
    b.case = caseWith(['〔現状のシステム〕', P_FIG1, n.md].join('\n\n'), [FIG1])
    await openCaseScreen()
    expectNotationRendered(hostEl(), n, '事例の本文')
  })

  // @covers REQ-724#body-and-figures
  it('文字の表を持つ事例の図表は文字の表が示されて画像は開くまで示されず、開くと画像が示され、文字の表を持たない図は画像が示される', async () => {
    const b = stubBackend()
    const both: Fig = { id: 'fig2', label: '図2', image: '/figures/ap/pm/2025r07a-pm01-fig2.png', tableMd: '| 経路 | 機器 |\n| --- | --- |\n| 前段 | 検査装置 |', description: '前段の機器の経路を表にした図' }
    b.case = caseWith(['〔現状のシステム〕', P_FIG1, P_FIG2, P_LAST].join('\n\n'), [FIG1, both])
    await openCaseScreen()
    expect(shownText(), '文字の表を持つ図表の文字の表が示されていない').toContain('検査装置')
    expect(shownImages(both.image!).length, '文字の表を持つ図表の画像が、開く前から文字の表と並んで示されている').toBe(0)
    expect(shownImages(FIG1.image!).length, '文字の表を持たない図の画像が示されていない').toBe(1)
    await open(controlNear(holderOf('検査装置'), /画像/, '図2 の画像'))
    expect(shownImages(both.image!).length, '開いても文字の表を持つ図表の画像が示されない').toBe(1)
    expect(shownText(), '画像を開いたら文字の表が消えた').toContain('検査装置')
  })

  // @covers REQ-724#figure-description-on-demand
  it('事例の図表の文字の説明は開く前は示されず、開くと読め、画像には文字の説明が画像の代わりの文として付く', async () => {
    const b = stubBackend()
    b.case = caseWith(['〔現状のシステム〕', P_FIG1, P_LAST].join('\n\n'), [FIG1])
    await openCaseScreen()
    const images = shownImages(FIG1.image!)
    expect(images.length, '図の画像が示されていない').toBe(1)
    expect(images[0].getAttribute('alt'), '画像の代わりの文が文字の説明でない').toBe(FIG1.description)
    expect(shownText(), '文字の説明が開く前から示されている').not.toContain(FIG1.description)
    await open(controlNear(images[0], /説明/, '図1 の文字の説明'))
    expect(shownText(), '開いても文字の説明が読めない').toContain(FIG1.description)
  })

  // @covers REQ-724#spaced-label-matched
  it('本文が呼び名と数字の間に半角か全角の空白を挟んで指す事例の図表も、その段落の直後に示される', async () => {
    const b = stubBackend()
    const half = '構成を図 1 に示す。'
    const full = '対策の一覧を表　1 にまとめた。'
    const body = ['〔現状のシステム〕', half, P_FIG1_AGAIN, full, P_LAST].join('\n\n')
    b.case = caseWith(body, [FIG1, TBL1])
    await openCaseScreen()
    const text = readingText()
    expectBetween(text, [FIG1], half, P_FIG1_AGAIN)
    expectBetween(text, [TBL1], full, P_LAST)
  })
})

describe('UC-046 答え始める前の設問の木', () => {
  // @covers REQ-724#choices-before-start
  it('答え始める前の事例の画面に、選択の設問の葉の解答群が示される', async () => {
    const b = stubBackend()
    const choices = { ア: '利用者の認証を強める', イ: '通信路を暗号化する', ウ: '操作の記録を残す', エ: '予備の機器を置く' }
    b.case = {
      ...CASE,
      items: [...CASE.items, { id: `${CASE.id}-s3`, parentId: null, level: 1, label: '設問3', prompt: '適切な対策を解答群の中から選べ。', answerForm: 'choice', charLimit: null, choices, choose: 'one' }],
    }
    await openCaseScreen()
    expect(trigger('startPmAttempt', WORDS.startPmAttempt), '前提: 答え始める前の画面でない').not.toBeNull()
    expect(b.sent('startPmAttempt').length, '前提: 答え始めていない').toBe(0)
    const text = shownText()
    for (const [mark, label] of Object.entries(choices)) {
      expect(text, `答え始める前に解答群の「${label}」が示されていない`).toContain(label)
      expect(text, `答え始める前に解答群の記号「${mark}」が示されていない`).toContain(mark)
    }
  })
})

describe('UC-046 解答例の備考', () => {
  // @covers REQ-732#answer-note-shown
  it('備考のある解答例には備考が添えて示され、備考の無い解答例には備考が出ない', async () => {
    const b = stubBackend(attemptOf())
    b.reveal = { ...REVEAL, items: REVEAL.items.map((i) => (i.itemId === S2 ? { ...i, answerExample: { ...i.answerExample, note: '順不同' } } : i)) }
    await openCaseScreen()
    await enterAnswering()
    await type(S1A, 'WAF')
    await type(S2, 'スクリプトを動かさないため')
    await press('revealPmAnswers')
    expect(squash(leafBoxAfterReveal(S2).textContent), '備考のある解答例に備考が示されない').toContain('順不同')
    expect(squash(leafBoxAfterReveal(S1A).textContent), '備考の無い解答例に備考が出ている').not.toContain('順不同')
  })
})
