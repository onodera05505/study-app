// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  ATTEMPT_SCORED,
  CASE_NEW,
  CASE_OLD,
  EMPTY_WORDS,
  EXAMPLE_2,
  EXAMPLE_2_ALT,
  EXAMPLE_A,
  MY_ANSWER_2,
  MY_ANSWER_A,
  POINT_2_CHECKED,
  POINT_A,
  REASONING_A,
  RETRY,
  REVIEW_INTENT,
  REVIEW_SOURCE,
  expectEmphasized,
  expectNotationRendered,
  notationOf,
  openApp,
  pmRoutes,
  stubFetch,
  toAttemptsOf,
  type Screen,
} from './UC-045_fixture'

let screen: Screen | null = null

beforeEach(() => {
  localStorage.clear()
  sessionStorage.clear()
})

afterEach(async () => {
  if (screen) await screen.close()
  screen = null
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
})

const CASES = [CASE_NEW.title, CASE_OLD.title]
const SCORED = '自己採点を終えた'

async function openScoredAttempt(s: Screen) {
  await toAttemptsOf(s, '情報セキュリティ', CASE_NEW.title, CASES)
  await s.untilText(SCORED)
  const row = s.controlNear(SCORED, /./, ['答え中', '答えを出した'])
  if (!row) throw new Error('自己採点を終えた取り組みを開く操作が無い')
  await s.click(row)
}

function smallestHolding(host: HTMLElement, part: string): HTMLElement {
  const squash = (t: string | null) => (t ?? '').replace(/\s+/g, ' ')
  const all = [...host.querySelectorAll<HTMLElement>('*')].filter((el) => squash(el.textContent).includes(part))
  const leaf = all.filter((el) => ![...el.children].some((c) => squash(c.textContent).includes(part)))
  if (!leaf.length) throw new Error(`「${part}」が画面に無い`)
  return leaf[0]
}

function sectionOf(host: HTMLElement, part: string, label: RegExp): HTMLElement | null {
  let el: HTMLElement | null = smallestHolding(host, part)
  while (el && el !== host) {
    if (label.test((el.textContent ?? '').replace(/\s+/g, ' '))) return el
    el = el.parentElement
  }
  return null
}

describe('UC-047 取り組みの一覧と取り組みを見返す画面', () => {
  // @covers REQ-748#empty-distinct-from-loading
  it('取り組みが無いと、取り組みの一覧は取得の最中とは違う、取り組みがまだ無いことの表示になる', async () => {
    let release: () => void = () => {}
    const hold = new Promise<void>((r) => (release = r))
    stubFetch(pmRoutes((p) => (p === '/api/pm/attempts' ? { hold, body: { attempts: [] } } : undefined)), 'ap')
    screen = await openApp('ap', '/')
    await toAttemptsOf(screen, '情報セキュリティ', CASE_NEW.title, CASES)
    const loading = screen.text()
    const emptyAttempts = new RegExp(`取り組み[^。]*(${EMPTY_WORDS.source})`)
    expect(loading, '取得の最中に取り組みが無いことが出ている').not.toMatch(emptyAttempts)
    release()
    await screen.until(() => emptyAttempts.test(screen!.text()), '取り組みがまだ無いことが示されない')
    expect(screen.text()).not.toBe(loading)
  })

  // @covers REQ-751#fetch-failure-with-retry
  it('取り組みの一覧と取り組み 1 件の画面で、取得の失敗が読み直す手段とともに示され、読み直すと取得し直す', async () => {
    let listFails = true
    let oneFails = true
    const calls = stubFetch(
      pmRoutes((p) => {
        if (p === '/api/pm/attempts' && listFails) return { fail: true }
        if (p === `/api/pm/attempts/${ATTEMPT_SCORED.id}` && oneFails) return { status: 500, body: { error: '取り組みを今は取り出せません。' } }
        return undefined
      }),
      'ap',
    )
    screen = await openApp('ap', '/')
    await toAttemptsOf(screen, '情報セキュリティ', CASE_NEW.title, CASES)
    await screen.until(() => screen!.controls(RETRY).length > 0, '取り組みの一覧の取得の失敗に読み直す手段が無い')
    const before = calls.filter((c) => c.path === '/api/pm/attempts').length
    listFails = false
    await screen.press(RETRY)
    await screen.untilText(SCORED)
    expect(calls.filter((c) => c.path === '/api/pm/attempts').length, '読み直しても取り組みの一覧を取得し直していない').toBeGreaterThan(before)

    const row = screen.controlNear(SCORED, /./, ['答え中', '答えを出した'])
    if (!row) throw new Error('自己採点を終えた取り組みを開く操作が無い')
    await screen.click(row)
    await screen.until(() => screen!.controls(RETRY).length > 0, '取り組み 1 件の取得の失敗に読み直す手段が無い')
    expect(screen.text(), '取り組みが取れなかったのに解答例が出ている').not.toContain(EXAMPLE_2)
    const beforeOne = calls.filter((c) => c.path === `/api/pm/attempts/${ATTEMPT_SCORED.id}`).length
    oneFails = false
    await screen.press(RETRY)
    await screen.untilText(EXAMPLE_2)
    expect(calls.filter((c) => c.path === `/api/pm/attempts/${ATTEMPT_SCORED.id}`).length, '読み直しても取り組みを取得し直していない').toBeGreaterThan(beforeOne)
  })

  // @covers REQ-747#answers-and-scores
  it('自己採点を終えた取り組みを開くと、午後の答え・○・△・× の段・選んだ採点の観点が記録したとおりに示される', async () => {
    stubFetch(pmRoutes(), 'ap')
    screen = await openApp('ap', '/')
    await openScoredAttempt(screen)
    await screen.untilText(MY_ANSWER_2)
    expect(screen.text(), '午後の答えが出ていない').toContain(MY_ANSWER_A)
    const leafA = sectionOf(screen.host, MY_ANSWER_A, new RegExp(EXAMPLE_A))
    const leaf2 = sectionOf(screen.host, MY_ANSWER_2, new RegExp(EXAMPLE_2))
    expect(leafA, '設問の葉 a の答えと解答例が同じまとまりに無い').not.toBeNull()
    expect(leaf2, '設問2 の答えと解答例が同じまとまりに無い').not.toBeNull()
    expect((leafA!.textContent ?? ''), '× を付けた設問の葉に × が出ていない').toContain('×')
    expect((leaf2!.textContent ?? ''), '△ を付けた設問の葉に △ が出ていない').toContain('△')
    const checked = smallestHolding(screen.host, POINT_2_CHECKED)
    const box = checked.closest('label')?.querySelector('input') ?? checked.querySelector('input') ?? checked.parentElement?.querySelector('input')
    const marked = box ? (box as HTMLInputElement).checked : /✓|✔|選んだ|当てはまる/.test(checked.parentElement?.textContent ?? '')
    expect(marked, '選んだ採点の観点が選んだものとして示されていない').toBe(true)
  })

  // @covers REQ-747#ipa-and-own-distinct
  it('解答例（別解を含む）と、自前の採点の観点・午後の解説が、取り違えない別のまとまりで示され、出題趣旨の要約は出典とともに示される', async () => {
    stubFetch(pmRoutes(), 'ap')
    screen = await openApp('ap', '/')
    await openScoredAttempt(screen)
    await screen.untilText(EXAMPLE_2)
    expect(screen.text(), '別解が出ていない').toContain(EXAMPLE_2_ALT)
    const example = sectionOf(screen.host, EXAMPLE_A, /解答例/)
    const point = sectionOf(screen.host, POINT_A, /採点の観点/)
    const reasoning = sectionOf(screen.host, REASONING_A, /午後の解説|解説/)
    expect(example, '解答例に「解答例」の見出しが付いていない').not.toBeNull()
    expect(point, '採点の観点に「採点の観点」の見出しが付いていない').not.toBeNull()
    expect(reasoning, '午後の解説に見出しが付いていない').not.toBeNull()
    expect(example!.textContent ?? '', '解答例のまとまりに採点の観点が混ざっている').not.toContain(POINT_A)
    expect(point!.textContent ?? '', '採点の観点のまとまりに解答例が混ざっている').not.toContain(EXAMPLE_A)
    const exampleLeaf = smallestHolding(screen.host, EXAMPLE_2_ALT)
    expect(exampleLeaf.textContent ?? '', '別解が採点の観点の中に出ている').not.toContain(POINT_2_CHECKED)
    expect(screen.text(), '出題趣旨の要約が出ていない').toContain(REVIEW_INTENT)
    expect(screen.text(), '出題趣旨の要約の出典が出ていない').toContain(REVIEW_SOURCE)
  })

  // @covers REQ-747#notation-rendered
  it('見返す取り組みの午後の解説の考え方とありがちな誤り・採点の観点の記法は、記号が文字のまま出ずに描かれて示される', async () => {
    const n = notationOf('見返し')
    const pitfallWord = '見返しの誤り'
    const pointWord = '見返しの観点'
    const [first, second] = ATTEMPT_SCORED.reveal.items
    const attempt = {
      ...ATTEMPT_SCORED,
      reveal: {
        ...ATTEMPT_SCORED.reveal,
        items: [
          { ...first, points: [{ id: 'p1', text: `**${pointWord}**を答えている` }], explanation: { ...first.explanation!, reasoning: n.md, pitfalls: [`**${pitfallWord}**に気を付ける。`] } },
          second,
        ],
      },
    }
    stubFetch(pmRoutes((p) => (p === `/api/pm/attempts/${ATTEMPT_SCORED.id}` ? { body: attempt } : undefined)), 'ap')
    screen = await openApp('ap', '/')
    await openScoredAttempt(screen)
    await screen.untilText(n.strong)
    expectNotationRendered(screen.host, n, '午後の解説の考え方')
    expectEmphasized(screen.host, pitfallWord, 'ありがちな誤り')
    expectEmphasized(screen.host, pointWord, '採点の観点')
  })
})
