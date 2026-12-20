// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { CASE, closeScreen, hostEl, openCaseScreen, resetStorage, stubBackend, type Json } from './UC-046_fixture'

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

function spanOf(text: string, needle: string, what: string): { start: number; end: number } {
  const n = flat(needle)
  const start = text.indexOf(n)
  expect(start, `${what}が画面に無い: ${needle}`).toBeGreaterThanOrEqual(0)
  return { start, end: start + n.length }
}

type Fig = { id: string; label: string; image: string | null; tableMd: string | null; description: string }

const markOf = (f: Fig) =>
  f.tableMd
    ? f.tableMd
        .trim()
        .split('\n')
        .pop()!
        .split('|')
        .map((c) => c.trim())
        .filter((c) => c !== '')
        .join('')
    : flat(f.description)

function figureAt(text: string, f: Fig): number {
  return spanOf(text, markOf(f), `事例の図表 ${f.id}`).start
}

function timesShown(text: string, f: Fig): number {
  const mark = flat(markOf(f))
  let n = 0
  for (let at = text.indexOf(mark); at >= 0; at = text.indexOf(mark, at + mark.length)) n++
  return n
}

function expectRightAfter(text: string, figs: Fig[], after: string, before: string | null) {
  const a = spanOf(text, after, '本文の段落')
  const b = before === null ? null : spanOf(text, before, '本文の段落')
  let prev = a.end
  for (const f of figs) {
    const at = figureAt(text, f)
    expect(at, `${f.id}（${f.label}）が、呼び名が最初に出る段落「${after}」より前に示されている`).toBeGreaterThanOrEqual(a.end)
    if (b) expect(at, `${f.id}（${f.label}）が、その段落の次の段落「${before}」より後に示されている（本文の末尾に回ったか、別の段落の後に示された）`).toBeLessThan(b.start)
    expect(at, `${f.id}（${f.label}）が番号の順に続いていない`).toBeGreaterThanOrEqual(prev)
    prev = at
  }
}

function expectShownOnce(text: string, figs: Fig[]) {
  for (const f of figs) expect(timesShown(text, f), `${f.id}（${f.label}）が重ねて示されている`).toBe(1)
}

const tbl = (n: number): Fig => ({
  id: `tbl${n}`,
  label: `表${n}`,
  image: null,
  tableMd: `| 項目 | 内容 |\n| --- | --- |\n| 表${n}の行 | 表${n}の値 |`,
  description: `表${n}の内容の一覧`,
})
const fig = (n: number): Fig => ({
  id: `fig${n}`,
  label: `図${n}`,
  image: `/figures/ap/pm/2025r07a-pm01-fig${n}.png`,
  tableMd: null,
  description: `図${n}の構成を示す配置図`,
})

const T2 = tbl(2)
const T3 = tbl(3)
const T4 = tbl(4)
const T5 = tbl(5)
const F1 = fig(1)
const F2 = fig(2)
const F3 = fig(3)

const HEAD = '〔現状のシステム〕'
const P_NEXT = '会員は端末から Web サーバに接続する。'
const P_LAST = '対策は段階を分けて入れる。'

const caseWith = (body: string, figures: Fig[]): Json => ({ ...CASE, body, figures })

async function openWith(paragraphs: string[], figures: Fig[]): Promise<string> {
  const b = stubBackend()
  b.case = caseWith(paragraphs.join('\n\n'), figures)
  await openCaseScreen()
  return readingText()
}

beforeEach(() => {
  resetStorage()
})

afterEach(closeScreen)

describe('UC-046 範囲で呼ばれる事例の図表を示す位置', () => {
  // @covers REQ-724#range-mention-matched
  it('本文が「表 2〜4」（波ダッシュ・空白あり）と範囲で指すと、表2・表3・表4 がその段落の直後に番号の順に示され、本文の末尾に回らない', async () => {
    const p = '検討した対策を表 2〜4 にまとめた。'
    const text = await openWith([HEAD, p, P_NEXT, P_LAST], [T3, T2, T4])
    expectRightAfter(text, [T2, T3, T4], p, P_NEXT)
  })

  // @covers REQ-724#range-mention-matched
  it('本文が「表2～表4」（全角チルダ・後ろの端の呼び名あり・空白なし）と範囲で指すと、表2・表3・表4 がその段落の直後に番号の順に示される', async () => {
    const p = '機器の一覧を表2～表4 に示す。'
    const text = await openWith([HEAD, p, P_NEXT, P_LAST], [T2, T3, T4])
    expectRightAfter(text, [T2, T3, T4], p, P_NEXT)
  })

  // @covers REQ-724#range-mention-matched
  it('本文が「図 1～3」（全角チルダ・後ろの端の呼び名なし・空白あり）と範囲で指すと、図1・図2・図3 がその段落の直後に番号の順に示される', async () => {
    const p = '構成の変遷を図 1～3 に示す。'
    const text = await openWith([HEAD, p, P_NEXT, P_LAST], [F2, F3, F1])
    expectRightAfter(text, [F1, F2, F3], p, P_NEXT)
  })

  // @covers REQ-724#kara-not-range
  it('本文が「表 2 から 8 である」と呼び名と数字の後に「から」と数字を続けると、その段落の直後には表2 だけが示され、表3・表4 はそれぞれが個別に呼ばれた段落の直後に示される', async () => {
    const pKara = '必要な台数の見積もりは表 2 から 8 である。'
    const p3 = '対策の費用を表3 に示す。'
    const pBetween = '費用は年度ごとに見直す。'
    const p4 = '機器の配置を表4 に示す。'
    const text = await openWith([HEAD, pKara, P_NEXT, p3, pBetween, p4, P_LAST], [T2, T3, T4])
    expectRightAfter(text, [T2], pKara, P_NEXT)
    expectRightAfter(text, [T3], p3, pBetween)
    expectRightAfter(text, [T4], p4, P_LAST)
    expectShownOnce(text, [T2, T3, T4])
  })

  // @covers REQ-724#first-of-range-or-single-wins
  it('個別に呼ぶ段落（範囲の間の表3）が範囲で呼ぶ段落より先なら、表3 は先の段落の直後にだけ示され、範囲の段落の直後には残りの表2・表4 が番号の順に示される', async () => {
    const pSingle = '対策の費用を表3 に示す。'
    const pRange = '検討した対策を表 2〜4 にまとめた。'
    const text = await openWith([HEAD, pSingle, P_NEXT, pRange, P_LAST], [T2, T3, T4])
    expectRightAfter(text, [T3], pSingle, P_NEXT)
    expectRightAfter(text, [T2, T4], pRange, P_LAST)
    expectShownOnce(text, [T2, T3, T4])
  })

  // @covers REQ-724#first-of-range-or-single-wins
  it('個別に呼ぶ段落（範囲の端の表4）が範囲で呼ぶ段落より先なら、表4 は先の段落の直後にだけ示され、範囲の段落の直後に重ねて示されない', async () => {
    const pSingle = '機器の台数を表4 に示す。'
    const pRange = '機器の一覧を表2～表4 に示す。'
    const text = await openWith([HEAD, pSingle, P_NEXT, pRange, P_LAST], [T2, T3, T4])
    expectRightAfter(text, [T4], pSingle, P_NEXT)
    expectRightAfter(text, [T2, T3], pRange, P_LAST)
    expectShownOnce(text, [T2, T3, T4])
  })

  // @covers REQ-724#first-of-range-or-single-wins
  it('範囲で呼ぶ段落が個別に呼ぶ段落（範囲の端の表2・間の表3）より先なら、表2・表3・表4 は範囲の段落の直後にだけ示され、後の段落の直後に重ねて示されない', async () => {
    const pRange = '検討した対策を表 2〜4 にまとめた。'
    const pSingles = '表2 と表 3 の対策から先に入れる。'
    const text = await openWith([HEAD, pRange, P_NEXT, pSingles, P_LAST], [T2, T3, T4])
    expectRightAfter(text, [T2, T3, T4], pRange, P_NEXT)
    expectShownOnce(text, [T2, T3, T4])
    const later = spanOf(text, pSingles, '後の段落')
    const last = spanOf(text, P_LAST, '本文の最後の段落')
    for (const f of [T2, T3]) expect(text.slice(later.end, last.start), `${f.id} が後の段落の直後に重ねて示されている`).not.toContain(flat(markOf(f)))
  })
})

describe('UC-046 呼び名の出ない事例の図表（範囲を含む）', () => {
  // @covers REQ-724#unmentioned-figure-at-end
  it('個別にも範囲の中にも呼び名が出ない表5 は本文の末尾にまとめて示され、範囲の中の表3 は末尾に回らない', async () => {
    const pRange = '検討した対策を表 2〜4 にまとめた。'
    const text = await openWith([HEAD, pRange, P_NEXT, P_LAST], [T2, T3, T4, T5])
    expectRightAfter(text, [T2, T3, T4], pRange, P_NEXT)
    const last = spanOf(text, P_LAST, '本文の最後の段落')
    expect(figureAt(text, T5), '呼び名の出ない表5 が本文の末尾より前に示されている').toBeGreaterThanOrEqual(last.end)
    expect(figureAt(text, T3), '範囲の中の表3 が本文の末尾に回された').toBeLessThan(last.start)
  })
})
