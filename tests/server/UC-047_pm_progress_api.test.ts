import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import {
  LEAF_2,
  LEAF_A,
  ME,
  OTHER,
  call,
  fieldOf,
  ok,
  pmWorld,
  putAttempt,
  putCase,
  putExplanation,
  refusal,
  registryFields,
  retireCase,
  type Json,
  type PmWorld,
} from './UC-045_fixture'

const FIELDS = registryFields('ap')
const A = FIELDS.find((f) => f.required)!.code
const B = FIELDS.find((f) => !f.required)!.code
const X = '2025r07a-pm01'
const Y = '2025r07h-pm01'
const Z = '2024r06a-pm01'

function threeCases(w: PmWorld) {
  putCase(w, { id: X, field: A })
  putCase(w, { id: Y, field: A })
  putCase(w, { id: Z, field: A })
  putCase(w, { id: '2025r07a-pm02', field: B })
}

const markOf = (guide: Json, id: string) => {
  const c = (guide.cases as Json[]).find((x) => x.id === id)
  if (!c) throw new Error(`事例 ${id} が分野の事例の一覧に無い`)
  return c.scored
}

describe('UC-047 午後の進み具合（GET /api/pm/fields）', () => {
  // @covers REQ-744#scored-case-count
  it('自己採点を終えた取り組みを持つ事例の数は、同じ事例の取り組みが何回あっても 1 と数えられる', async () => {
    const w = pmWorld()
    threeCases(w)
    putAttempt(w, { id: 'x1', caseId: X, status: 'scored', startedAt: 1_000 })
    putAttempt(w, { id: 'x2', caseId: X, status: 'scored', startedAt: 2_000 })
    putAttempt(w, { id: 'x3', caseId: X, status: 'scored', startedAt: 3_000 })
    putAttempt(w, { id: 'y1', caseId: Y, status: 'scored', startedAt: 1_500 })
    const body = await ok(w, '/api/pm/fields')
    expect(fieldOf(body, A).scoredCaseCount).toBe(2)
    expect(fieldOf(body, B).scoredCaseCount).toBe(0)
  })

  // @covers REQ-744#good-rate-from-latest
  it('○ の割合は、事例ごとの自己採点を終えた取り組みのうち始めた時刻が最も新しい物の設問の葉から求まる', async () => {
    const w = pmWorld()
    threeCases(w)
    putAttempt(w, { id: 'x-old', caseId: X, status: 'scored', startedAt: 1_000, scores: [0, 0] })
    putAttempt(w, { id: 'x-new', caseId: X, status: 'scored', startedAt: 2_000, scores: [2, 2] })
    putAttempt(w, { id: 'y-new', caseId: Y, status: 'scored', startedAt: 3_000, scores: [2, 1] })
    putAttempt(w, { id: 'y-old', caseId: Y, status: 'scored', startedAt: 500, scores: [2, 2] })
    const body = await ok(w, '/api/pm/fields')
    expect(fieldOf(body, A).goodRate, '○ の割合が最も新しい取り組みの葉（○○ と ○△ の 4 つのうち ○ が 3）から求まっていない').toBeCloseTo(0.75, 10)
  })

  // @covers REQ-744#rescore-keeps-order
  it('先に始めた取り組みを後から記録し直しても、○ の割合は後に始めた取り組みの設問の葉から求まる', async () => {
    const w = pmWorld()
    threeCases(w)
    putAttempt(w, { id: 'x-early', caseId: X, status: 'scored', startedAt: 1_000, scores: [0, 0] })
    putAttempt(w, { id: 'x-late', caseId: X, status: 'scored', startedAt: 2_000, scores: [2, 2] })
    w.db.prepare('UPDATE pm_attempts SET scored_at = ? WHERE id = ?').run(9_000, 'x-early')
    const order = w.db.prepare("SELECT id FROM pm_attempts WHERE case_id = ? AND status = 'scored' ORDER BY scored_at DESC").all(X) as { id: string }[]
    expect(order.map((r) => r.id), '仕込み: 先に始めた取り組みの記録が後でない').toEqual(['x-early', 'x-late'])
    const body = await ok(w, '/api/pm/fields')
    expect(fieldOf(body, A).scoredCaseCount).toBe(1)
    expect(fieldOf(body, A).goodRate, '○ の割合が後に始めた取り組み（○○）から求まっていない').toBe(1)
  })

  // @covers REQ-744#no-rate-without-scores
  it('自己採点を終えた事例の無い分野には、○ の割合が無い（null）', async () => {
    const w = pmWorld()
    threeCases(w)
    putAttempt(w, { id: 'x1', caseId: X, status: 'scored', startedAt: 1_000, scores: [2, 0] })
    putAttempt(w, { id: 'b1', caseId: '2025r07a-pm02', status: 'revealed', startedAt: 1_000 })
    const body = await ok(w, '/api/pm/fields')
    expect(fieldOf(body, B).goodRate, '自己採点の前の取り組みだけの分野に割合がある').toBeNull()
    expect(fieldOf(body, B).scoredCaseCount).toBe(0)
    for (const f of FIELDS.filter((x) => x.code !== A && x.code !== B)) expect(fieldOf(body, f.code).goodRate, `取り組みの無い分野 ${f.code} に割合がある`).toBeNull()
    expect(fieldOf(body, A).goodRate).toBeCloseTo(0.5, 10)
  })

  // @covers REQ-744#not-yet-scored-excluded
  it('答え中と答えを出した取り組みは、事例の数にも ○ の割合にも入らない', async () => {
    const w = pmWorld()
    threeCases(w)
    putAttempt(w, { id: 'x-scored', caseId: X, status: 'scored', startedAt: 1_000, scores: [2, 0] })
    putAttempt(w, { id: 'x-revealed', caseId: X, status: 'revealed', startedAt: 2_000 })
    putAttempt(w, { id: 'y-answering', caseId: Y, status: 'answering', startedAt: 2_500 })
    putAttempt(w, { id: 'z-revealed', caseId: Z, status: 'revealed', startedAt: 3_000 })
    const body = await ok(w, '/api/pm/fields')
    expect(fieldOf(body, A).scoredCaseCount).toBe(1)
    expect(fieldOf(body, A).goodRate).toBeCloseTo(0.5, 10)
  })
})

describe('UC-047 事例の済みの印（GET /api/pm/fields/{code}）', () => {
  // @covers REQ-745#scored-mark
  it('自己採点を終えた取り組みを持つ事例に済みの印が付く（後に答え中の取り組みがあっても）', async () => {
    const w = pmWorld()
    threeCases(w)
    putAttempt(w, { id: 'x1', caseId: X, status: 'scored', startedAt: 1_000 })
    putAttempt(w, { id: 'x2', caseId: X, status: 'answering', startedAt: 2_000 })
    const guide = await ok(w, `/api/pm/fields/${A}`)
    expect(markOf(guide, X)).toBe(true)
  })

  // @covers REQ-745#not-scored-no-mark
  it('取り組みが無いか、自己採点の前の取り組みだけの事例には済みの印が付かない', async () => {
    const w = pmWorld()
    threeCases(w)
    putAttempt(w, { id: 'y1', caseId: Y, status: 'answering', startedAt: 1_000 })
    putAttempt(w, { id: 'z1', caseId: Z, status: 'revealed', startedAt: 1_000 })
    const guide = await ok(w, `/api/pm/fields/${A}`)
    expect(markOf(guide, X), '取り組みの無い事例に済みの印がある').toBe(false)
    expect(markOf(guide, Y), '答え中だけの事例に済みの印がある').toBe(false)
    expect(markOf(guide, Z), '答えを出しただけの事例に済みの印がある').toBe(false)
  })
})

describe('UC-047 取り組みの一覧（GET /api/pm/attempts）', () => {
  // @covers REQ-746#newest-first
  it('取り組みが始めた時刻の新しい順に返る', async () => {
    const w = pmWorld()
    threeCases(w)
    putAttempt(w, { id: 'a-mid', caseId: Y, status: 'scored', startedAt: 2_000 })
    putAttempt(w, { id: 'a-old', caseId: X, status: 'scored', startedAt: 1_000 })
    putAttempt(w, { id: 'a-new', caseId: Z, status: 'answering', startedAt: 3_000 })
    const body = await ok(w, '/api/pm/attempts')
    expect(body.attempts.map((a: { id: string }) => a.id)).toEqual(['a-new', 'a-mid', 'a-old'])
  })

  // @covers REQ-746#filter-by-case
  it('事例を指定すると、その事例の取り組みだけが返る', async () => {
    const w = pmWorld()
    threeCases(w)
    putAttempt(w, { id: 'x1', caseId: X, status: 'scored', startedAt: 1_000 })
    putAttempt(w, { id: 'x2', caseId: X, status: 'answering', startedAt: 3_000 })
    putAttempt(w, { id: 'y1', caseId: Y, status: 'scored', startedAt: 2_000 })
    const body = await ok(w, `/api/pm/attempts?caseId=${X}`)
    expect(body.attempts.map((a: { id: string }) => a.id)).toEqual(['x2', 'x1'])
    expect(body.attempts.every((a: { caseId: string }) => a.caseId === X)).toBe(true)
  })

  // @covers REQ-746#status-and-tally
  it('状態がそのとおりに付き、○・△・× の内訳は自己採点を終えた物だけが持つ', async () => {
    const w = pmWorld()
    threeCases(w)
    putAttempt(w, { id: 'x1', caseId: X, status: 'scored', startedAt: 1_000, scores: [2, 1] })
    putAttempt(w, { id: 'y1', caseId: Y, status: 'scored', startedAt: 1_100, scores: [0, 0] })
    putAttempt(w, { id: 'x2', caseId: X, status: 'answering', startedAt: 2_000 })
    putAttempt(w, { id: 'z1', caseId: Z, status: 'revealed', startedAt: 3_000 })
    const body = await ok(w, '/api/pm/attempts')
    const byId = Object.fromEntries(body.attempts.map((a: Json) => [a.id, a]))
    expect(byId.x1.status).toBe('scored')
    expect(byId.x1.tally).toEqual({ good: 1, partial: 1, bad: 0 })
    expect(byId.y1.tally).toEqual({ good: 0, partial: 0, bad: 2 })
    expect(byId.x2.status).toBe('answering')
    expect(byId.x2.tally).toBeNull()
    expect(byId.z1.status).toBe('revealed')
    expect(byId.z1.tally).toBeNull()
    expect(byId.x2.revealedAt).toBeNull()
    expect(byId.x1.scoredAt).not.toBeNull()
  })

  // @covers REQ-748#empty-distinct-from-loading
  it('本人の取り組みが無いと、断らずに空の一覧が返る', async () => {
    const w = pmWorld()
    threeCases(w)
    const res = await call(w, 'GET', '/api/pm/attempts')
    expect(res.status).toBe(200)
    expect(((await res.json()) as Json).attempts).toEqual([])
    const filtered = await call(w, 'GET', `/api/pm/attempts?caseId=${X}`)
    expect(filtered.status).toBe(200)
    expect(((await filtered.json()) as Json).attempts).toEqual([])
  })

  // @covers REQ-749#unknown-case-not-found
  it('投入されていない事例を指定すると、一覧を返さず見つからないこととして断られる', async () => {
    const w = pmWorld()
    threeCases(w)
    putAttempt(w, { id: 'x1', caseId: X, status: 'scored', startedAt: 1_000 })
    const r = await refusal(await call(w, 'GET', '/api/pm/attempts?caseId=2017h29h-pm11'))
    expect(r.status).toBe(404)
    expect(r.code).toBe('NOT_FOUND')
    expect(r.body && typeof r.body === 'object' ? Object.keys(r.body) : []).not.toContain('attempts')
  })
})

describe('UC-047 本人以外の取り組み', () => {
  // @covers REQ-750#others-not-counted
  it('他の人の自己採点は、本人の分野の数・○ の割合・済みの印に入らない', async () => {
    const w = pmWorld()
    threeCases(w)
    putAttempt(w, { id: 'mine-x', caseId: X, status: 'scored', startedAt: 1_000, scores: [0, 0] })
    putAttempt(w, { id: 'other-x', user: OTHER, caseId: X, status: 'scored', startedAt: 2_000, scores: [2, 2] })
    putAttempt(w, { id: 'other-y', user: OTHER, caseId: Y, status: 'scored', startedAt: 2_000, scores: [2, 2] })
    const fields = await ok(w, '/api/pm/fields')
    expect(fieldOf(fields, A).scoredCaseCount, '他の人の自己採点を終えた事例が数に入っている').toBe(1)
    expect(fieldOf(fields, A).goodRate, '他の人の自己採点が割合に入っている').toBe(0)
    const guide = await ok(w, `/api/pm/fields/${A}`)
    expect(markOf(guide, Y), '他の人だけが自己採点を終えた事例に済みの印がある').toBe(false)
    expect(markOf(guide, X)).toBe(true)
    const others = await ok(w, '/api/pm/fields', OTHER)
    expect(fieldOf(others, A).scoredCaseCount).toBe(2)
  })

  // @covers REQ-750#others-not-listed
  it('他の人の取り組みは、本人の取り組みの一覧に出ない', async () => {
    const w = pmWorld()
    threeCases(w)
    putAttempt(w, { id: 'mine-x', caseId: X, status: 'scored', startedAt: 1_000 })
    putAttempt(w, { id: 'other-x', user: OTHER, caseId: X, status: 'answering', startedAt: 2_000 })
    putAttempt(w, { id: 'other-y', user: OTHER, caseId: Y, status: 'scored', startedAt: 3_000 })
    const all = await ok(w, '/api/pm/attempts')
    expect(all.attempts.map((a: { id: string }) => a.id)).toEqual(['mine-x'])
    const ofX = await ok(w, `/api/pm/attempts?caseId=${X}`)
    expect(ofX.attempts.map((a: { id: string }) => a.id)).toEqual(['mine-x'])
    const ofY = await ok(w, `/api/pm/attempts?caseId=${Y}`)
    expect(ofY.attempts).toEqual([])
  })
})

describe('UC-047 自己採点を終えた取り組みを開く（GET /api/pm/attempts/{id}）', () => {
  // @covers REQ-747#answers-and-scores
  it('午後の答え・○・△・× の段・選んだ採点の観点が、記録したとおりに返る', async () => {
    const w = pmWorld()
    threeCases(w)
    putAttempt(w, { id: 'x1', caseId: X, status: 'scored', startedAt: 1_000, scores: [0, 2], answers: ['IDS', '防ぐため'], checked: [[], ['p1']] })
    const a = await ok(w, '/api/pm/attempts/x1')
    expect(a.status).toBe('scored')
    const answers = Object.fromEntries(a.answers.map((x: Json) => [x.itemId, x.text]))
    expect(answers).toEqual({ [LEAF_A(X)]: 'IDS', [LEAF_2(X)]: '防ぐため' })
    const scores = Object.fromEntries(a.scores.map((x: Json) => [x.itemId, [x.selfScore, x.pointsChecked]]))
    expect(scores).toEqual({ [LEAF_A(X)]: [0, []], [LEAF_2(X)]: [2, ['p1']] })
    expect(a.tally).toEqual({ good: 1, partial: 0, bad: 1 })
  })

  // @covers REQ-747#snapshot-at-reveal
  it('答えを出した後に解答例（別解と備考を含む）と採点の観点が投入し直されても、答えを出した時点の物が返る', async () => {
    const w = pmWorld()
    threeCases(w)
    putExplanation(w, LEAF_A(X), [{ id: 'p1', text: '前段で検査する仕組み' }])
    putExplanation(w, LEAF_2(X), [{ id: 'p1', text: 'スクリプトの実行' }])
    w.db.prepare("UPDATE pm_items SET answer_note = '順不同' WHERE id = ?").run(LEAF_A(X))
    const started = await call(w, 'POST', `/api/pm/cases/${X}/attempts`)
    expect(started.status, `取り組みを始められない: ${await started.clone().text()}`).toBe(200)
    const id = ((await started.json()) as Json).id as string
    const revealed = await call(w, 'POST', `/api/pm/attempts/${id}/reveal`, ME, {
      answers: [
        { itemId: LEAF_A(X), text: 'WAF' },
        { itemId: LEAF_2(X), text: '実行を防ぐため' },
      ],
    })
    expect(revealed.status, `答えを出せない: ${await revealed.clone().text()}`).toBe(200)
    w.db.prepare("UPDATE pm_items SET answer_example = '投入し直した解答例', answer_alts_json = '[\"投入し直した別解\"]', answer_note = '投入し直した備考' WHERE id = ?").run(LEAF_A(X))
    w.db.prepare('UPDATE pm_explanations SET points_json = ? WHERE item_id = ?').run(JSON.stringify([{ id: 'p1', text: '投入し直した観点' }]), LEAF_A(X))
    const scored = await call(w, 'PUT', `/api/pm/attempts/${id}/scores`, ME, {
      scores: [
        { itemId: LEAF_A(X), selfScore: 2, pointsChecked: ['p1'] },
        { itemId: LEAF_2(X), selfScore: 1, pointsChecked: [] },
      ],
    })
    expect(scored.status, `自己採点を記録できない: ${await scored.clone().text()}`).toBe(200)
    const a = await ok(w, `/api/pm/attempts/${id}`)
    const item = (a.reveal.items as Json[]).find((x) => x.itemId === LEAF_A(X))
    expect(item.answerExample, '解答例・別解・備考が答えを出した時点の物でない').toEqual({ text: 'WAF', alternatives: [], note: '順不同' })
    expect(item.points, '採点の観点が答えを出した時点の物でない').toEqual([{ id: 'p1', text: '前段で検査する仕組み' }])
  })

  // @covers REQ-747#removed-case-attempt-shown
  it('今の投入から無くなり印の立った事例の取り組みを開いても、答えの行が指す設問と午後の答え・段・採点の観点が返る', async () => {
    const w = pmWorld()
    threeCases(w)
    putAttempt(w, { id: 'x1', caseId: X, status: 'scored', startedAt: 1_000, scores: [1, 2], answers: ['IDS', '防ぐため'], checked: [[], ['p1']] })
    retireCase(w, X)
    const a = await ok(w, '/api/pm/attempts/x1')
    expect(a.caseId).toBe(X)
    expect(a.status).toBe('scored')
    expect(Object.fromEntries(a.answers.map((x: Json) => [x.itemId, x.text])), '印の立った事例の午後の答えが返らない').toEqual({ [LEAF_A(X)]: 'IDS', [LEAF_2(X)]: '防ぐため' })
    expect(Object.fromEntries(a.scores.map((x: Json) => [x.itemId, [x.selfScore, x.pointsChecked]])), '印の立った事例の段と選んだ観点が返らない').toEqual({ [LEAF_A(X)]: [1, []], [LEAF_2(X)]: [2, ['p1']] })
    const items = Object.fromEntries((a.reveal.items as Json[]).map((x) => [x.itemId, x]))
    expect(Object.keys(items).sort(), '答えの行が指す設問が返らない').toEqual([LEAF_A(X), LEAF_2(X)].sort())
    expect(items[LEAF_A(X)].points, '答えを出した時点の採点の観点が返らない').toEqual([{ id: 'p1', text: '観点1' }])
    expect(items[LEAF_2(X)].points).toEqual([{ id: 'p1', text: '観点2' }])
  })

  // @covers REQ-747#persist-v1-compat
  it('配備された版が書いた取り組みの記録の見本が、今のコードで取り組みとして開ける', async () => {
    const golden = JSON.parse(readFileSync(new URL('../../contracts/fixtures/pm-attempts-v1.json', import.meta.url), 'utf8')) as {
      pm_attempts: Record<string, unknown>[]
      pm_attempt_answers: Record<string, unknown>[]
    }
    expect(golden.pm_attempts.length, '見本が 1 件も無い').toBeGreaterThan(0)
    const w = pmWorld()
    putCase(w, { id: X, field: A })
    const insert = (table: string, row: Record<string, unknown>) => {
      const cols = Object.keys(row)
      w.db.prepare(`INSERT INTO ${table} (${cols.join(', ')}) VALUES (${cols.map(() => '?').join(', ')})`).run(...(cols.map((c) => row[c]) as never[]))
    }
    for (const row of golden.pm_attempts) insert('pm_attempts', row)
    for (const row of golden.pm_attempt_answers) insert('pm_attempt_answers', row)
    for (const row of golden.pm_attempts) {
      const user = row.user_id === ME.id ? ME : { ...ME, id: String(row.user_id) }
      const a = await ok(w, `/api/pm/attempts/${row.id}`, user)
      const rows = golden.pm_attempt_answers.filter((x) => x.attempt_id === row.id)
      expect(a.id).toBe(row.id)
      expect(a.caseId).toBe(row.case_id)
      expect(a.status).toBe(row.status)
      expect(a.startedAt).toBe(row.started_at)
      expect(a.revealedAt).toBe(row.revealed_at)
      expect(a.scoredAt).toBe(row.scored_at)
      const answers = Object.fromEntries(a.answers.map((x: Json) => [x.itemId, x.text]))
      for (const r of rows) if (r.answer_text !== '') expect(answers[String(r.item_id)], `見本の午後の答え ${r.item_id} が開けない`).toBe(r.answer_text)
      if (row.status === 'answering') {
        expect(a.reveal).toBeNull()
        expect(a.scores).toBeNull()
        expect(a.tally).toBeNull()
        continue
      }
      for (const r of rows) {
        const item = (a.reveal.items as Json[]).find((x) => x.itemId === r.item_id)
        expect(item, `見本の設問の葉 ${r.item_id} の控えが開けない`).toBeTruthy()
        expect(item.answerExample).toEqual({ text: r.answer_example, alternatives: JSON.parse(String(r.answer_alts_json)) })
        expect(item.points).toEqual(JSON.parse(String(r.points_json)))
      }
      if (row.status === 'scored') {
        const scores = Object.fromEntries(a.scores.map((x: Json) => [x.itemId, [x.selfScore, x.pointsChecked]]))
        for (const r of rows) expect(scores[String(r.item_id)]).toEqual([r.self_score, JSON.parse(String(r.points_checked_json))])
        const tally = { good: 0, partial: 0, bad: 0 }
        for (const r of rows) tally[(['bad', 'partial', 'good'] as const)[Number(r.self_score)]]++
        expect(a.tally).toEqual(tally)
      }
    }
  })
})
