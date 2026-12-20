// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { CASE, REVEAL, S1A, S2, attemptOf, closeScreen, enterAnswering, hostEl, leafBoxAfterReveal, openCaseScreen, press, resetStorage, squash, stubBackend, type, type Json } from './UC-046_fixture'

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

function figureAt(text: string, f: Fig): number {
  return spanOf(text, f.description, `事例の図表 ${f.id} の説明`).start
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
