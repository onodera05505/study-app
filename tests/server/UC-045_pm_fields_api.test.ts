import { describe, expect, it } from 'vitest'
import { call, fieldOf, ok, pmWorld, putCase, putGuide, refusal, registryFields, retireCase, ME } from './UC-045_fixture'

const FIELDS = registryFields('ap')
const REQUIRED = FIELDS.find((f) => f.required)!
const OPTIONAL = FIELDS.filter((f) => !f.required)
const A = REQUIRED.code
const B = OPTIONAL[0].code
const C = OPTIONAL[1].code

describe('UC-045 午後の分野の一覧（GET /api/pm/fields）', () => {
  // @covers REQ-716#all-fields-in-registry-order
  it('登録簿の午後の分野がすべて、登録簿の並びと名前で返る', async () => {
    const w = pmWorld()
    const body = await ok(w, '/api/pm/fields')
    expect(body.fields.map((f: { code: string }) => f.code), '午後の分野が登録簿の並びで全部そろっていない').toEqual(FIELDS.map((f) => f.code))
    expect(body.fields.map((f: { name: string }) => f.name), '午後の分野の名前が登録簿と違う').toEqual(FIELDS.map((f) => f.name))
  })

  // @covers REQ-716#required-mark
  it('必須の分野だけに必須の印が付く', async () => {
    const w = pmWorld()
    const body = await ok(w, '/api/pm/fields')
    expect(FIELDS.some((f) => !f.required), '登録簿に必須でない分野が無く、この検査が空振りになる').toBe(true)
    for (const f of FIELDS) expect(fieldOf(body, f.code).required, `分野 ${f.code} の必須の印が登録簿と違う`).toBe(f.required)
  })

  // @covers REQ-716#case-count-per-field
  it('分野ごとの事例の数が、その分野の今の投入に在る事例の数になり、事例が無い分野は 0 になる', async () => {
    const w = pmWorld()
    putCase(w, { id: '2025r07a-pm01', field: A })
    putCase(w, { id: '2025r07h-pm01', field: A })
    putCase(w, { id: '2024r06a-pm01', field: A })
    putCase(w, { id: '2025r07a-pm02', field: B })
    const body = await ok(w, '/api/pm/fields')
    expect(fieldOf(body, A).caseCount).toBe(3)
    expect(fieldOf(body, B).caseCount).toBe(1)
    for (const f of FIELDS.filter((x) => x.code !== A && x.code !== B)) expect(fieldOf(body, f.code).caseCount, `事例の無い分野 ${f.code} が 0 でない`).toBe(0)
  })

  // @covers REQ-716#removed-case-not-counted
  it('今の投入から無くなり、今の投入に無いことの印の立った事例は、分野の事例の数に入らない', async () => {
    const w = pmWorld()
    putCase(w, { id: '2025r07a-pm01', field: A })
    putCase(w, { id: '2024r06a-pm01', field: A })
    putCase(w, { id: '2025r07a-pm02', field: B })
    retireCase(w, '2024r06a-pm01')
    retireCase(w, '2025r07a-pm02')
    const body = await ok(w, '/api/pm/fields')
    expect(fieldOf(body, A).caseCount, '印の立った事例が分野の事例の数に入っている').toBe(1)
    expect(fieldOf(body, B).caseCount, '印の立った事例だけの分野が 0 でない').toBe(0)
  })
})

describe('UC-045 午後の分野を開く（GET /api/pm/fields/{code}）', () => {
  // @covers REQ-717#guide-of-the-field
  it('開いた分野の解き方の教材が返り、他の分野の教材が混ざらない', async () => {
    const w = pmWorld()
    putGuide(w, A, 'A の分野の概観です。', '## A の読み方\n\nA の本文。')
    putGuide(w, B, 'B の分野の概観です。', '## B の読み方\n\nB の本文。')
    putCase(w, { id: '2025r07a-pm01', field: A })
    const body = await ok(w, `/api/pm/fields/${A}`)
    expect(body.field).toEqual({ code: A, name: REQUIRED.name, required: true })
    expect(body.guide).toEqual({ overview: 'A の分野の概観です。', body: '## A の読み方\n\nA の本文。' })
    expect(JSON.stringify(body), '他の分野の教材が混ざっている').not.toContain('B の分野の概観')
  })

  // @covers REQ-717#cases-newest-first
  it('その分野の事例だけが、実施の時期の新しい順に返る', async () => {
    const w = pmWorld()
    putCase(w, { id: '2024r06a-pm01', field: A })
    putCase(w, { id: '2025r07h-pm01', field: A })
    putCase(w, { id: '2016h28h-pm01', field: A })
    putCase(w, { id: '2025r07a-pm01', field: A })
    putCase(w, { id: '2020r02o-pm01', field: A })
    putCase(w, { id: '2025r07a-pm02', field: B })
    const body = await ok(w, `/api/pm/fields/${A}`)
    expect(body.cases.map((c: { id: string }) => c.id)).toEqual(['2025r07a-pm01', '2025r07h-pm01', '2024r06a-pm01', '2020r02o-pm01', '2016h28h-pm01'])
  })

  // @covers REQ-717#removed-case-not-listed
  it('今の投入から無くなり、今の投入に無いことの印の立った事例は、分野の事例の一覧に出ない', async () => {
    const w = pmWorld()
    putCase(w, { id: '2025r07a-pm01', field: A })
    putCase(w, { id: '2024r06a-pm01', field: A })
    putCase(w, { id: '2023r05a-pm01', field: A })
    retireCase(w, '2024r06a-pm01')
    const body = await ok(w, `/api/pm/fields/${A}`)
    expect(body.cases.map((c: { id: string }) => c.id), '印の立った事例が一覧に出ている').toEqual(['2025r07a-pm01', '2023r05a-pm01'])
  })

  // @covers REQ-717#citation-and-modified
  it('事例ごとに投入された出典が付き、原本から変えた事例にだけ一部改変が付く', async () => {
    const w = pmWorld()
    putCase(w, { id: '2025r07a-pm01', field: A, citation: '令和7年度 秋期 応用情報技術者試験 午後 問1', modified: false })
    putCase(w, { id: '2025r07h-pm01', field: A, citation: '令和7年度 春期 応用情報技術者試験 午後 問1', modified: true })
    const body = await ok(w, `/api/pm/fields/${A}`)
    const byId = Object.fromEntries(body.cases.map((c: { id: string }) => [c.id, c]))
    expect(byId['2025r07a-pm01'].citation).toBe('令和7年度 秋期 応用情報技術者試験 午後 問1')
    expect(byId['2025r07h-pm01'].citation).toBe('令和7年度 春期 応用情報技術者試験 午後 問1')
    expect(byId['2025r07a-pm01'].modified, '原本のままの事例に一部改変が付いている').toBe(false)
    expect(byId['2025r07h-pm01'].modified, '原本から変えた事例に一部改変が付いていない').toBe(true)
  })

  // @covers REQ-718#no-guide-yet-with-cases
  it('解き方の教材がまだ無い分野を開くと、教材が無いこと（null）と、その分野の事例の一覧が返る', async () => {
    const w = pmWorld()
    putGuide(w, A, 'A の分野の概観です。', 'A の本文。')
    putCase(w, { id: '2025r07a-pm05', field: B })
    const body = await ok(w, `/api/pm/fields/${B}`)
    expect(body.guide, '教材の無い分野に教材が返っている').toBeNull()
    expect(body.cases.map((c: { id: string }) => c.id)).toEqual(['2025r07a-pm05'])
  })

  // @covers REQ-719#no-cases-distinct-from-loading
  it('事例がまだ無い分野を開くと、断らずに空の事例の一覧が返る', async () => {
    const w = pmWorld()
    putCase(w, { id: '2025r07a-pm01', field: A })
    const res = await call(w, 'GET', `/api/pm/fields/${C}`)
    expect(res.status, '事例の無い分野が断られている').toBe(200)
    const body = (await res.json()) as { cases: unknown[] }
    expect(body.cases).toEqual([])
  })

  // @covers REQ-722#unknown-field-not-found
  it('登録簿の午後の分野に無いコードの分野は、教材も事例も返さず見つからないこととして断られる', async () => {
    const w = pmWorld()
    putGuide(w, A, 'A の分野の概観です。', 'A の本文。')
    putCase(w, { id: '2025r07a-pm01', field: A })
    const r = await refusal(await call(w, 'GET', '/api/pm/fields/no_such_field'))
    expect(r.status).toBe(404)
    expect(r.code).toBe('NOT_FOUND')
    expect(JSON.stringify(r.body), '断りの本文に事例か教材が入っている').not.toMatch(/2025r07a-pm01|A の分野の概観/)
    expect(r.body && typeof r.body === 'object' ? Object.keys(r.body) : []).not.toContain('cases')
  })
})

const PM_ROUTES: [string, string, unknown?][] = [
  ['GET', '/api/pm/fields'],
  ['GET', '/api/pm/fields/security'],
  ['GET', '/api/pm/cases/2025r07a-pm01'],
  ['POST', '/api/pm/cases/2025r07a-pm01/attempts', {}],
  ['GET', '/api/pm/attempts'],
  ['GET', '/api/pm/attempts?caseId=2025r07a-pm01'],
  ['GET', '/api/pm/attempts/0b6f2d3a-8c41-4e7a-9a52-6d1e0f3b7c24'],
  ['PUT', '/api/pm/attempts/0b6f2d3a-8c41-4e7a-9a52-6d1e0f3b7c24/answers', { answers: [] }],
  ['POST', '/api/pm/attempts/0b6f2d3a-8c41-4e7a-9a52-6d1e0f3b7c24/reveal', { answers: [] }],
  ['PUT', '/api/pm/attempts/0b6f2d3a-8c41-4e7a-9a52-6d1e0f3b7c24/scores', { scores: [] }],
]

describe('UC-045 午後の区分を持たない学び', () => {
  // @covers REQ-721#pm-routes-not-found
  it('午後の区分を持たない学びでは、午後のどの経路も、本人と分かる要求でも分からない要求でも見つからないこととして断られる', async () => {
    const w = pmWorld('ip')
    for (const [method, path, body] of PM_ROUTES) {
      for (const who of [ME, null]) {
        const r = await refusal(await call(w, method, path, who, body))
        const label = `${method} ${path}（${who ? '本人と分かる' : '本人と分からない'}要求）`
        expect(r.status, `${label} が 404 で断られていない`).toBe(404)
        expect(r.code, `${label} の断りの名前が NOT_FOUND でない`).toBe('NOT_FOUND')
      }
    }
  })
})
