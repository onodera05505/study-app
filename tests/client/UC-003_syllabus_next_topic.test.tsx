// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, type ReactNode } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { Home } from '../../src/client/pages/Home'
import { TopicDetail } from '../../src/client/pages/TopicDetail'
import { invalidateCached } from '../../src/client/lib/api'

type Over = Record<string, unknown>
type Candidate = { id: number; term: string; questionCount: number; field: string }

const NOTE = 'シラバスを補う論点'

const SYLLABUS: Candidate = { id: 612, term: 'まだ出ていない範囲の論点', questionCount: 0, field: 'テクノロジ系' }
const COUNTED: Candidate = { id: 231, term: '一度だけ出た論点', questionCount: 1, field: 'ストラテジ系' }

const me = (nextTopics: Candidate[]) => ({
  user: { id: 'u-1', name: '学ぶ人', role: 'MEMBER' },
  topics: { total: 500, understood: 20, partly: 5 },
  recentSessions: [],
  nextTopics,
  visits: { today: '2026-10-01', streak: 4, longest: 11, total: 37 },
})

const EXPLANATION = '暗号化する鍵と復号する鍵を分け、暗号化する側の鍵を公開してよい方式。'
const QUESTION_TEXT = '公開鍵暗号方式を用いて送信者が受信者宛てのメッセージを暗号化するとき、暗号化に使う鍵はどれか。'

const QUESTION = {
  id: '2018h30a-38',
  number: 38,
  examLabel: '平成30年度秋期',
  text: QUESTION_TEXT,
  choices: { ア: '受信者の公開鍵', イ: '受信者の秘密鍵', ウ: '送信者の公開鍵', エ: '送信者の秘密鍵' },
  answer: 'ア',
  hasFigure: 0,
  figureDescription: null,
  figureImage: null,
  citation: '平成30年度秋期 問38',
  modified: 0,
  timesAsked: 1,
  otherCitations: [],
  explanation: null,
}

const detail = (nextTopic: { id: number; term: string; questionCount: number; frequencyTier: number | null }) => ({
  topic: {
    id: 418,
    term: '公開鍵暗号方式',
    subtitle: null,
    explanation: EXPLANATION,
    detail: null,
    questionCount: 9,
    frequencyTier: 3,
    isNew: 0,
    status: 0,
    statusSource: 'auto',
    field: 'テクノロジ系',
    major: '技術要素',
    middle: 'セキュリティ',
    middleNo: 12,
    itemName: '暗号技術',
    tier: null,
  },
  questions: [QUESTION],
  prerequisites: [],
  siblings: [],
  nextTopic,
  neighbors: null,
})

let container: HTMLElement
let root: Root

const squash = (t: string | null | undefined) => (t ?? '').replace(/\s+/g, ' ').trim()

const ZERO_COUNT = /(^|\D)0\s*回|出題(頻度|回数)\D{0,4}0(\D|$)/
const ONE_COUNT = /(^|\D)1(\D|$)/

function blockOf(href: string, stopWords: string[]): string {
  const link = [...container.querySelectorAll('a')].find((a) => a.getAttribute('href') === href)
  if (!link) throw new Error(`${href} への導線が画面に無い`)
  let el: HTMLElement = link
  while (el.parentElement && el.parentElement !== container) {
    const t = el.parentElement.textContent ?? ''
    if (stopWords.some((w) => t.includes(w))) break
    el = el.parentElement
  }
  return squash(el.textContent)
}

function stubApi(meBody: unknown, detailBody: unknown) {
  vi.stubGlobal('fetch', async (raw: string) => {
    const url = new URL(String(raw), 'http://localhost')
    let body: unknown = {}
    if (url.pathname.endsWith('/me')) body = meBody
    else if (/\/topics\/\d+$/.test(url.pathname)) body = detailBody
    else if (url.pathname.endsWith('/sessions/current')) body = { session: null }
    else if (url.pathname.endsWith('/glossary')) body = { glossary: [] }
    else if (url.pathname.endsWith('/exams')) body = { exams: [] }
    return { ok: true, status: 200, text: async () => JSON.stringify(body), json: async () => body }
  })
}

async function draw(node: ReactNode, entry: string) {
  await act(async () => {
    root.render(null)
  })
  await act(async () => {
    root.render(
      <MemoryRouter initialEntries={[entry]}>
        <Routes>
          <Route path="/" element={node} />
          <Route path="/topics/:id" element={node} />
          <Route path="/topics" element={<div>論点の一覧</div>} />
          <Route path="/practice" element={<div>練習テスト</div>} />
          <Route path="/sessions/:id" element={<div>出題の画面</div>} />
        </Routes>
      </MemoryRouter>,
    )
  })
}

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

describe('ホームの次に学ぶのシラバスを補う論点（UC-003）', () => {
  // @covers REQ-757#home-syllabus-candidate-noted
  it('紐づく過去問が 0 件の候補には、出題回数を示さず、シラバスを補う論点であることを示す', async () => {
    stubApi(me([COUNTED, SYLLABUS]), {})
    await draw(<Home />, '/')
    const row = blockOf(`/topics/${SYLLABUS.id}`, [COUNTED.term])
    expect(row, '0 件の候補の論点名が出ていない').toContain(SYLLABUS.term)
    expect(row, `0 件の候補にシラバスを補う論点であることが示されていない: ${row}`).toContain(NOTE)
    expect(row, `0 件の候補に出題回数 0 が示されている: ${row}`).not.toMatch(ZERO_COUNT)
  })

  // @covers REQ-757#home-counted-candidate-not-noted
  it('紐づく過去問が 1 件の候補には、出題回数を示し、シラバスを補う論点であることを示さない', async () => {
    stubApi(me([COUNTED, SYLLABUS]), {})
    await draw(<Home />, '/')
    const row = blockOf(`/topics/${COUNTED.id}`, [SYLLABUS.term])
    expect(row, '1 件の候補の論点名が出ていない').toContain(COUNTED.term)
    expect(row, `1 件の候補に出題回数 1 が示されていない: ${row}`).toMatch(ONE_COUNT)
    expect(row, `1 件の候補にシラバスを補う論点と示されている: ${row}`).not.toContain(NOTE)
  })
})

describe('論点の画面の次に学ぶのシラバスを補う論点（UC-003）', () => {
  const STOP = [EXPLANATION, QUESTION_TEXT]

  // @covers REQ-757#detail-syllabus-next-noted
  it('次に学ぶが紐づく過去問 0 件の論点なら、出題回数を示さず、シラバスを補う論点であることを示す', async () => {
    stubApi(me([]), detail({ id: SYLLABUS.id, term: SYLLABUS.term, questionCount: 0, frequencyTier: null }))
    await draw(<TopicDetail />, '/topics/418')
    expect(squash(container.textContent), '論点の教材が示されていない').toContain(EXPLANATION)
    const next = blockOf(`/topics/${SYLLABUS.id}`, STOP)
    expect(next, '次に学ぶの論点名が出ていない').toContain(SYLLABUS.term)
    expect(next, `次に学ぶにシラバスを補う論点であることが示されていない: ${next}`).toContain(NOTE)
    expect(next, `次に学ぶに出題回数 0 が示されている: ${next}`).not.toMatch(ZERO_COUNT)
  })

  // @covers REQ-757#detail-counted-next-not-noted
  it('次に学ぶが紐づく過去問 1 件の論点なら、出題回数を示し、シラバスを補う論点であることを示さない', async () => {
    stubApi(me([]), detail({ id: COUNTED.id, term: COUNTED.term, questionCount: 1, frequencyTier: 1 }))
    await draw(<TopicDetail />, '/topics/418')
    expect(squash(container.textContent), '論点の教材が示されていない').toContain(EXPLANATION)
    const next = blockOf(`/topics/${COUNTED.id}`, STOP)
    expect(next, '次に学ぶの論点名が出ていない').toContain(COUNTED.term)
    expect(next, `次に学ぶに出題回数 1 が示されていない: ${next}`).toMatch(ONE_COUNT)
    expect(next, `次に学ぶにシラバスを補う論点と示されている: ${next}`).not.toContain(NOTE)
    expect(squash(container.textContent), '論点の画面にシラバスを補う論点と示されている').not.toContain(NOTE)
  })
})
