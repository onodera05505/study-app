// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, createElement as h } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { MemoryRouter } from 'react-router-dom'
import { App } from '../../src/client/App'
import { setToken } from '../../src/client/lib/api'

const FIELD = 'テクノロジ系'
const MIDDLE = 'セキュリティ'
const TARGET = { id: 418, term: '公開鍵暗号方式', questionCount: 9 }
const OTHER = { id: 419, term: '共通鍵暗号方式', questionCount: 7 }
const TOPIC_LIST = [OTHER, TARGET]
const TERMS = TOPIC_LIST.map((t) => t.term)
const UNDERSTOOD = 3
const PARTLY = 2
const NOT_YET = 1
const UNANSWERED = 0

type Understanding = { status: number; statusSource: 'auto' | 'override' }
let understanding = new Map<number, Understanding>()
let records = new Map<number, number>()

const STRUCTURE = {
  overview: '情報を守る考え方と、それを支える暗号・認証の仕組みを学ぶ。',
  groups: [{ no: 1, name: '暗号と証明書', description: '鍵の持ち方で暗号を分け、署名と証明書で相手を確かめる。' }],
}
const row = (t: { id: number; term: string; questionCount: number }) => ({
  id: t.id,
  term: t.term,
  subtitle: null,
  questionCount: t.questionCount,
  frequencyTier: 3,
  ...understanding.get(t.id)!,
  field: FIELD,
  middle: MIDDLE,
  itemNo: 3,
  itemName: '暗号技術',
  groupNo: 1,
  isNew: 0,
  sortOrder: null,
  round: null,
  roundLabel: null,
  tier: null,
})
const countWith = (status: number) => TOPIC_LIST.filter((t) => understanding.get(t.id)!.status === status).length
const nextTopics = () =>
  TOPIC_LIST.filter((t) => understanding.get(t.id)!.status !== UNDERSTOOD)
    .sort((a, b) => b.questionCount - a.questionCount)
    .map((t) => ({ ...t, field: FIELD }))

const DRILL_QUESTION = {
  text: '公開鍵暗号方式を用いて送信者が受信者宛てのメッセージを暗号化するとき、暗号化に使う鍵はどれか。',
  choices: { ア: '受信者の公開鍵', イ: '受信者の秘密鍵', ウ: '送信者の公開鍵', エ: '送信者の秘密鍵' },
  citation: '平成30年度秋期 問38',
  modified: false,
  hasFigure: false,
  figureDescription: null,
  figureImage: null,
  timesAsked: 2,
  otherCitations: ['平成28年度春期 問40'],
}
const WRONG_CHOICE = '受信者の秘密鍵'
const SESSION_ID = '8f14e45f-ea2b-4f1c-9a3e-6b1d2c7f4a90'
let drillAnswered = 0

const RECENT = { id: '6b2c91f4-10ad-4e7b-8d53-0c7f9a4e2b18', kind: 'middle', scopeLabel: `単元「${MIDDLE}」`, questionCount: 20, correctCount: 14, finishedAt: 1759276800 }
const VISITS = { today: '2026-10-01', streak: 4, longest: 11, total: 37 }

type Call = { url: string; method: string; body?: string }
let calls: Call[] = []
const countOf = (part: string, method = 'GET') => calls.filter((c) => c.method === method && c.url.includes(part)).length

let releaseRecord: (() => void) | null = null

function json(body: unknown, status = 200) {
  return { ok: status < 400, status, text: async () => JSON.stringify(body), json: async () => body }
}

function stubApi() {
  calls = []
  understanding = new Map([
    [TARGET.id, { status: UNANSWERED, statusSource: 'auto' }],
    [OTHER.id, { status: UNANSWERED, statusSource: 'auto' }],
  ])
  records = new Map()
  drillAnswered = 0
  releaseRecord = null
  vi.stubGlobal('fetch', async (raw: string, init?: RequestInit) => {
    const url = new URL(String(raw), 'http://localhost')
    const method = (init?.method ?? 'GET').toUpperCase()
    const sent = init?.body ? String(init.body) : undefined
    calls.push({ url: url.pathname + url.search, method, body: sent })
    const p = url.pathname
    const q = url.searchParams

    const progress = p.match(/\/topics\/(\d+)\/progress$/)
    if (method === 'PUT' && progress) {
      const id = Number(progress[1])
      const status = Number(JSON.parse(sent ?? '{}').status)
      await new Promise<void>((resolve) => {
        releaseRecord = resolve
      })
      records.set(id, status)
      understanding.set(id, { status, statusSource: 'override' })
      return json({ ok: true, status })
    }
    if (method === 'POST' && p.endsWith('/sessions'))
      return json({ id: SESSION_ID, kind: 'drill', scopeLabel: `論点「${TARGET.term}」`, questionCount: 2, timeLimitSec: null }, 201)
    if (method === 'POST' && p.endsWith(`/sessions/${SESSION_ID}/answer`)) {
      drillAnswered += 1
      understanding.set(TARGET.id, { status: NOT_YET, statusSource: 'auto' })
      return json({
        correct: false,
        correctAnswer: 'ア',
        explanation: {
          correctReason: '正解。受信者の公開鍵で暗号化する。',
          choices: [{ label: 'イ', term: '秘密鍵', note: '本人だけが持ち、復号や署名に使う鍵。' }],
        },
        remaining: 2 - drillAnswered,
        finished: false,
      })
    }

    let body: unknown = {}
    if (p.includes('version.json')) body = { build: 'abc1234', at: '2026-10-01T00:00:00Z' }
    else if (p.endsWith('/auth/config')) body = { sso: true, portal: 'https://manabiba.example', app: 'ip' }
    else if (p.endsWith('/fields'))
      body = {
        fields: [
          {
            field: FIELD,
            topics: TOPIC_LIST.length,
            questions: 16,
            understood: countWith(UNDERSTOOD),
            partly: countWith(PARTLY),
            untouched: countWith(NOT_YET),
            unanswered: countWith(UNANSWERED),
          },
        ],
      }
    else if (p.endsWith('/categories'))
      body = { categories: [{ middleNo: 12, middle: MIDDLE, major: '技術要素', field: FIELD, topics: TOPIC_LIST.length, questions: 16, understood: countWith(UNDERSTOOD) }] }
    else if (p.endsWith('/sessions/current')) body = { session: null }
    else if (p.endsWith(`/sessions/${SESSION_ID}/current`))
      body = {
        session: { id: SESSION_ID, kind: 'drill', scopeLabel: `論点「${TARGET.term}」`, questionCount: 2, sourceExam: null },
        question: { idx: drillAnswered, ...DRILL_QUESTION },
        answered: drillAnswered,
        remainingSec: null,
        finished: false,
      }
    else if (/\/topics\/\d+$/.test(p)) {
      const id = Number(p.split('/').at(-1))
      const t = TOPIC_LIST.find((x) => x.id === id)!
      const next = nextTopics().find((x) => x.id !== id) ?? null
      body = {
        topic: {
          id,
          term: t.term,
          subtitle: null,
          explanation: `${t.term} の短い説明です。`,
          detail: null,
          questionCount: t.questionCount,
          frequencyTier: 3,
          isNew: 0,
          ...understanding.get(id)!,
          field: FIELD,
          major: '技術要素',
          middle: MIDDLE,
          middleNo: 12,
          itemName: '暗号技術',
          tier: null,
        },
        questions: [],
        prerequisites: [],
        siblings: [],
        nextTopic: next && { id: next.id, term: next.term, questionCount: next.questionCount, frequencyTier: 3 },
        neighbors: null,
      }
    } else if (p.endsWith('/topics')) {
      const status = q.get('status')
      const chosen = status === null ? null : status.split(',').filter((s) => s !== '').map(Number)
      body = {
        structure: STRUCTURE,
        topics: TOPIC_LIST.map(row).filter((r) => chosen === null || chosen.includes(r.status)),
      }
    } else if (p.endsWith('/glossary')) body = { glossary: [] }
    else if (p.endsWith('/me'))
      body = {
        user: { id: '8a0f1d62-3c47-4b10-9f85-d2e6a1c70b33', name: '山田 太郎', role: 'MEMBER' },
        topics: { total: TOPIC_LIST.length, understood: countWith(UNDERSTOOD), partly: countWith(PARTLY) },
        recentSessions: [RECENT],
        nextTopics: nextTopics(),
        visits: VISITS,
      }
    else if (p.endsWith('/exams')) body = { exams: [] }
    else if (p.endsWith('/sessions')) body = { sessions: [] }
    return json(body)
  })
}

let host: HTMLElement
let root: Root | null = null

const squash = (t: string | null | undefined) => (t ?? '').replace(/\s+/g, ' ').trim()
const text = () => squash(host.textContent)

const CONTROLS = 'button, [role="button"], [role="radio"], [role="checkbox"], summary, a, input[type="radio"], input[type="checkbox"]'
const nameOf = (el: Element) => {
  const aria = el.getAttribute('aria-label')
  if (aria) return squash(aria)
  const labels = (el as HTMLInputElement).labels
  if (labels && labels.length) return squash([...labels].map((l) => l.textContent).join(' '))
  return squash(el.textContent)
}
const controls = (name: string | RegExp) =>
  [...host.querySelectorAll<HTMLElement>(CONTROLS)].filter((el) =>
    typeof name === 'string' ? nameOf(el).includes(name) : name.test(nameOf(el)),
  )
async function click(el: HTMLElement) {
  await act(async () => {
    el.click()
  })
}
async function press(name: string | RegExp) {
  const els = controls(name)
  const target = (typeof name === 'string' ? els.find((el) => nameOf(el) === name) : undefined) ?? els[0]
  if (!target) throw new Error(`「${name}」の操作が画面に無い`)
  await click(target)
}

function stageIn(t: string): string | null {
  let rest = t.replace(/理解度/g, '')
  const found: string[] = []
  for (const name of ['やや理解', '未理解', '理解', '未']) {
    if (rest.includes(name)) found.push(name)
    rest = rest.split(name).join('')
  }
  return found.length === 1 ? found[0] : null
}

const STAGES = ['未理解', 'やや理解', '理解']
const stageControls = () =>
  [...host.querySelectorAll<HTMLElement>(CONTROLS)].filter((el) => {
    const n = nameOf(el)
    return STAGES.includes(stageIn(n) ?? '') && !TERMS.some((t) => n.includes(t))
  })
async function pressStage(stage: string) {
  const el = stageControls().find((x) => stageIn(nameOf(x)) === stage)
  if (!el) throw new Error(`理解度の操作に「${stage}」の選択肢が無い`)
  await click(el)
}
const isChosen = (el: HTMLElement) =>
  el.getAttribute('aria-pressed') === 'true' ||
  el.getAttribute('aria-checked') === 'true' ||
  el.getAttribute('aria-selected') === 'true' ||
  (el.getAttribute('aria-current') ?? 'false') !== 'false' ||
  (el instanceof HTMLInputElement && el.checked)
function chosenStage(): string | null {
  const els = stageControls()
  expect(els.map((e) => stageIn(nameOf(e))), '理解度の操作が 3 段階の名前を持つ選択肢になっていない').toEqual(STAGES)
  const marked = els.filter(isChosen)
  expect(marked.length, '選ばれている選択肢が 2 つ以上ある').toBeLessThanOrEqual(1)
  return marked.length ? stageIn(nameOf(marked[0])) : null
}

const SOURCES = ['回答の履歴からの判定', '本人の上書き']
function shownUnderstanding(): { stage: string | null; source: string } {
  const ctrls = stageControls()
  const candidates = [...host.querySelectorAll<HTMLElement>('*')].filter((el) =>
    SOURCES.some((s) => squash(el.textContent).includes(s)),
  )
  for (const el of candidates.reverse()) {
    let t = squash(el.textContent)
    for (const c of ctrls) if (el.contains(c)) t = t.replace(squash(c.textContent), '')
    const sources = SOURCES.filter((s) => t.includes(s))
    for (const s of SOURCES) t = t.split(s).join('')
    const stage = stageIn(t)
    if (stage && sources.length === 1) return { stage, source: sources[0] }
  }
  throw new Error('論点の画面に理解度が、回答の履歴からの判定か本人の上書きかの別とともに示されていない')
}

function rowOf(term: string): HTMLElement {
  const others = TERMS.filter((t) => t !== term)
  const els = [...host.querySelectorAll<HTMLElement>('*')].filter(
    (el) => squash(el.textContent).includes(term) && ![...el.children].some((c) => squash(c.textContent).includes(term)),
  )
  let el = els[els.length - 1]
  if (!el) throw new Error(`論点「${term}」が一覧に出ていない`)
  while (el.parentElement && el.parentElement !== host) {
    if (others.some((o) => squash(el.parentElement!.textContent).includes(o))) break
    el = el.parentElement
  }
  return el
}

async function open(entry: string) {
  host = document.createElement('div')
  document.body.appendChild(host)
  root = createRoot(host)
  window.history.replaceState({}, '', entry)
  await act(async () => {
    root!.render(h(MemoryRouter, { initialEntries: [entry] }, h(App)))
  })
}

beforeEach(() => {
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
  localStorage.clear()
  sessionStorage.clear()
  stubApi()
  setToken('token-for-scenario')
})

afterEach(async () => {
  releaseRecord?.()
  if (root) {
    await act(async () => root!.unmount())
    host.remove()
    root = null
  }
  vi.unstubAllGlobals()
})

describe('UC-003 論点の理解度を記録して次に学ぶ論点を辿る', () => {
  // @scenario UC-003
  it('回答の履歴からの判定を上書きし、演習で回答して判定に戻り、ホームの次に学ぶから論点を辿る', async () => {
    await open('/topics')
    await press(MIDDLE)
    await press(TARGET.term)
    expect(text(), '論点の画面が出ていない').toContain(`${TARGET.term} の短い説明です。`)

    expect(shownUnderstanding(), '回答の無い論点の理解度が未の判定として示されていない').toEqual({
      stage: '未',
      source: '回答の履歴からの判定',
    })
    expect(chosenStage(), '未なのに理解度の操作のどれかが選ばれている').toBeNull()

    await pressStage('やや理解')

    expect(releaseRecord, '理解度の記録を求めていない').not.toBeNull()
    expect(chosenStage(), '記録の完了を待たずに選んだ段階が示されていない').toBe('やや理解')

    await act(async () => {
      releaseRecord!()
    })
    const puts = calls.filter((c) => c.method === 'PUT' && c.url.includes(`/api/topics/${TARGET.id}/progress`))
    expect(puts, '理解度の記録が 1 回だけ求められていない').toHaveLength(1)
    expect(JSON.parse(puts[0].body ?? '{}').status, '記録に選んだ段階が入っていない').toBe(PARTLY)
    expect([...records.entries()], '記録がその論点の 1 件になっていない').toEqual([[TARGET.id, PARTLY]])

    expect(shownUnderstanding(), '記録した段階が本人の上書きとして示されていない').toEqual({
      stage: 'やや理解',
      source: '本人の上書き',
    })
    expect(chosenStage(), '今の段階の選択肢が色によらず見分けられる形で示されていない').toBe('やや理解')

    const fieldsBefore = countOf('/api/fields')
    await press(/戻る/)
    expect(stageIn(squash(rowOf(TARGET.term).textContent)), '論点の一覧の行に記録した段階が出ていない').toBe('やや理解')
    expect(stageIn(squash(rowOf(OTHER.term).textContent)), '記録していない論点の行が未でない').toBe('未')

    await press(/戻る/)
    expect(countOf('/api/fields'), '理解度を記録したのに分野の集計を取り直していない').toBeGreaterThan(fieldsBefore)

    await press(MIDDLE)
    await press(TARGET.term)
    await press(/論点ドリル/)
    const started = calls.filter((c) => c.method === 'POST' && /\/api\/sessions$/.test(c.url))
    expect(started, '論点ドリルを始めていない').toHaveLength(1)
    expect(JSON.parse(started[0].body ?? '{}'), '開いている論点の論点ドリルになっていない').toMatchObject({
      kind: 'drill',
      topicId: TARGET.id,
    })
    expect(text(), '演習の問題が出ていない').toContain(DRILL_QUESTION.text)
    await press(WRONG_CHOICE)
    expect(countOf(`/api/sessions/${SESSION_ID}/answer`, 'POST'), '回答が送られていない').toBe(1)

    await press('ホーム')

    expect(text()).toContain('次に学ぶ')
    expect(text().indexOf(TARGET.term), '次に学ぶが出題頻度の高い順に並んでいない').toBeLessThan(
      text().indexOf(OTHER.term),
    )
    expect(text(), '次に学ぶに出題頻度が出ていない').toContain(String(TARGET.questionCount))
    expect(text(), '次に学ぶに分野が出ていない').toContain(FIELD)
    expect(text(), '連続記録が出ていない').toContain('連続記録')
    expect(text()).toContain(String(VISITS.streak))
    expect(text(), '最近の結果が出ていない').toContain(RECENT.scopeLabel)

    await press(TARGET.term)
    expect(text(), '次に学ぶから論点の画面へ移れていない').toContain(`${TARGET.term} の短い説明です。`)

    expect(shownUnderstanding(), '回答したのに本人の上書きが効いたままになっている').toEqual({
      stage: '未理解',
      source: '回答の履歴からの判定',
    })
    expect(chosenStage(), '理解度の操作が回答の履歴からの判定の段階を選んでいない').toBe('未理解')

    expect(text()).toContain('次に学ぶ')
    expect(controls(OTHER.term).length, '論点の画面に次に学ぶの先頭への導線が無い').toBeGreaterThan(0)

    expect([...records.entries()]).toEqual([[TARGET.id, PARTLY]])
    expect(understanding.get(TARGET.id)).toEqual({ status: NOT_YET, statusSource: 'auto' })
  })
})
