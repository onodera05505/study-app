// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { TopicDetail } from '../../src/client/pages/TopicDetail'
import { invalidateCached } from '../../src/client/lib/api'

type Over = Record<string, unknown>

const QUESTION = {
  id: '2018h30a-38',
  number: 38,
  examLabel: '平成30年度秋期',
  text: '公開鍵暗号方式を用いて送信者が受信者宛てのメッセージを暗号化するとき、暗号化に使う鍵はどれか。',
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

const EXPLANATION = '暗号化する鍵と復号する鍵を分け、暗号化する側の鍵を公開してよい方式。'

const detail = (over: Over = {}) => {
  const { topic: topicOver, ...rest } = over
  return {
    topic: {
      id: 418,
      term: '公開鍵暗号方式',
      subtitle: null,
      explanation: EXPLANATION,
      detail: null,
      questionCount: 9,
      frequencyTier: 3,
      isNew: 0,
      status: 2,
      statusSource: 'override',
      field: 'テクノロジ系',
      major: '技術要素',
      middle: 'セキュリティ',
      middleNo: 12,
      itemName: '暗号技術',
      tier: null,
      ...((topicOver as Over | undefined) ?? {}),
    },
    questions: [QUESTION],
    prerequisites: [],
    siblings: [],
    nextTopic: null,
    neighbors: null,
    ...rest,
  }
}

let container: HTMLElement
let root: Root

const squash = (t: string | null | undefined) => (t ?? '').replace(/\s+/g, ' ').trim()
const text = () => squash(container.textContent)

function stubApi(body: unknown) {
  vi.stubGlobal('fetch', async (raw: string) => {
    const url = new URL(String(raw), 'http://localhost')
    const payload = /\/topics\/\d+$/.test(url.pathname) ? body : url.pathname.endsWith('/glossary') ? { glossary: [] } : {}
    return { ok: true, status: 200, text: async () => JSON.stringify(payload), json: async () => payload }
  })
}

async function draw(body: unknown) {
  await act(async () => {
    root.render(null)
  })
  invalidateCached()
  stubApi(body)
  await act(async () => {
    root.render(
      <MemoryRouter initialEntries={['/topics/418']}>
        <Routes>
          <Route path="/topics/:id" element={<TopicDetail />} />
          <Route path="/topics" element={<div>論点の一覧</div>} />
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
})

afterEach(async () => {
  await act(async () => {
    root.render(null)
  })
  vi.unstubAllGlobals()
})
describe('シラバスを補う論点の教材（UC-002）', () => {
  // @covers REQ-688#syllabus-topic-noted
  it('紐づく過去問が 0 件の論点の教材では、出題回数を示さず、シラバスを補う論点であることを示す', async () => {
    await draw(detail({ topic: { questionCount: 0, frequencyTier: null }, questions: [] }))
    expect(text(), '教材が示されていない').toContain(EXPLANATION)
    expect(text(), 'シラバスを補う論点であることが示されていない').toContain('シラバスを補う論点')
    expect(text(), '出題回数 0 が示されている').not.toMatch(/(^|\D)0\s*回|出題(頻度|回数)\D{0,4}0(\D|$)/)
  })

  // @covers REQ-688#counted-topic-not-noted
  it('紐づく過去問が 1 件の論点の教材では、出題回数を示し、シラバスを補う論点であることを示さない', async () => {
    await draw(detail({ topic: { questionCount: 1, frequencyTier: 1 } }))
    expect(text(), '教材が示されていない').toContain(EXPLANATION)
    expect(text(), '出題回数 1 が示されていない').toMatch(/(^|\D)1(\D|$)/)
    expect(text(), 'シラバスを補う論点と示されている').not.toContain('シラバスを補う論点')
  })
})
