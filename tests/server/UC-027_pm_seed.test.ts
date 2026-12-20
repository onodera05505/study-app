import fs from 'node:fs'
import path from 'node:path'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { seededDbFile, withDbFile, type Ws } from './UC-027_fixture'
import {
  PM_STATEMENT,
  buildSeed,
  checkSeed,
  cleanPmWorkspaces,
  figureImage,
  fixtureCases,
  fixtureJson,
  layPm,
  leavesOf,
  nodesOf,
  pmDir,
  pmWorkspace,
  verifySeed,
  type Json,
  type Out,
  type PmItem,
} from './UC-027_pm_fixture'

vi.setConfig({ testTimeout: 300_000, hookTimeout: 600_000 })

const EXAM = '2025r07a'
const CASE_1 = `${EXAM}-pm01`
const CASE_2 = `${EXAM}-pm02`
const CASE_3 = `${EXAM}-pm03`
const ANSWERS = `pm/answers/${EXAM}.json`
const REVIEWS = `pm/reviews/${EXAM}.json`
const S1 = (ws: Ws) => `${ws.data}/seed.sql`
const S2 = (ws: Ws) => `${ws.data}/seed_pm_next.sql`
const NO_PM = (ws: Ws) => `${ws.data}/seed_without_pm.sql`
const EDITED_BODY_LINE = '\n\n〔追記〕\n見直しの結果は翌月の経営会議で報告する。'
const EDITED_ANSWER = '利用者ごとに発行したクライアント証明書'

const ok = (r: Out, label: string) => expect(r.status, `${label} が終了 0 で終わらない:\n${r.out}`).toBe(0)

let ws: Ws
let first: Out
let second: Out
let withoutPm: Out

const pmRel = (rel: string) => `${pmDir(ws)}/${rel.replace(/^pm\//, '')}`
const editPm = (rel: string, f: (v: Json) => void) => {
  const v = ws.readJson(pmRel(rel))
  f(v)
  ws.writeJson(pmRel(rel), v)
}

function layNextRound(): void {
  layPm(ws)
  editPm(`pm/cases/${EXAM}_pm01.json`, (c) => {
    c.body += EDITED_BODY_LINE
  })
  editPm(ANSWERS, (a) => {
    a.answers[`${CASE_1}-s2-1`].text = EDITED_ANSWER
    for (const k of Object.keys(a.answers)) if (k.startsWith(`${CASE_3}-`)) delete a.answers[k]
  })
  editPm(REVIEWS, (r) => {
    delete r.reviews[CASE_3]
  })
  editPm(`pm/explanations/${CASE_1}.json`, (e) => {
    e.items[`${CASE_1}-s1-a`].topics = [206]
  })
  ws.remove(pmRel(`pm/cases/${EXAM}_pm03.json`))
  ws.remove(pmRel(`pm/explanations/${CASE_3}.json`))
  ws.remove(pmRel(`pm/explanations/${CASE_2}.json`))
}

beforeAll(() => {
  ws = pmWorkspace('ap')
  layPm(ws)
  first = buildSeed(ws)
  ws.remove(pmDir(ws))
  withoutPm = buildSeed(ws, ['--out', NO_PM(ws)])
  layNextRound()
  second = buildSeed(ws, ['--out', S2(ws)])
  layPm(ws)
})

afterAll(() => cleanPmWorkspaces())

const seedText = (rel: string, built: Out, label: string) => {
  ok(built, label)
  return ws.readText(rel)
}
const s1 = () => seedText(S1(ws), first, '午後を含む投入の組み立て')
const s2 = () => seedText(S2(ws), second, '次の午後を含む投入の組み立て')
const noPm = () => seedText(NO_PM(ws), withoutPm, '午後を除いた投入の組み立て')

let s1Db = ''
const s1DbFile = () => (s1Db ||= seededDbFile(ws, 's1', s1()))
const all = (file: string, sql: string, ...params: (string | number)[]): Json[] => withDbFile(file, (db) => db.prepare(sql).all(...params) as Json[])
const one = (file: string, sql: string, ...params: (string | number)[]): Json => withDbFile(file, (db) => db.prepare(sql).get(...params) as Json)

const casesOf = () => fixtureCases()
const answersOf = () => fixtureJson(ANSWERS).answers as Record<string, { text: string; alternatives: string[]; note?: string }>
const parentOf = (items: PmItem[], parent: string | null = null): [string, string | null][] =>
  items.flatMap((i) => [[i.id, parent] as [string, string | null], ...parentOf(i.children ?? [], i.id)])

describe('UC-027 午後の区分を持つ学びの投入に、午後の事例と午後の解説と解き方の教材を組み立てる（REQ-711）', () => {
  // @covers REQ-711#cases-items-answers
  it('事例の本文と設問の木と、設問の葉の解答例と別解と解答例の備考が、事例と設問の ID のまま投入に入り、備考の無い解答例は備考を空で持つ', () => {
    s1()
    expect(first.json?.pmCases, `投入に含めた午後の事例の数が違う:\n${first.out}`).toBe(3)
    const db = s1DbFile()
    const cases = casesOf()
    for (const c of cases) {
      const row = one(db, 'SELECT id, exam, number, field, title, body FROM pm_cases WHERE id = ?', c.id)
      expect(row, `事例 ${c.id} の行が無い`).toMatchObject({ id: c.id, exam: c.exam, number: c.number, field: c.field, title: c.title, body: c.body })
      const items = all(db, 'SELECT id, parent_id FROM pm_items WHERE case_id = ? ORDER BY id', c.id).map((r) => [r.id, r.parent_id])
      expect(items, `事例 ${c.id} の設問の木が違う`).toEqual(parentOf(c.items).sort((a, b) => a[0].localeCompare(b[0])))
    }
    const answers = answersOf()
    const leaves = cases.flatMap((c) => leavesOf(c.items))
    expect(leaves.filter((l) => answers[l.id].note).length, '仕込み: 備考を持つ解答例が無い').toBeGreaterThan(0)
    expect(leaves.filter((l) => !answers[l.id].note).length, '仕込み: 備考の無い解答例が無い').toBeGreaterThan(0)
    for (const leaf of leaves) {
      const row = one(db, 'SELECT answer_example, answer_alts_json, answer_note, answer_form FROM pm_items WHERE id = ?', leaf.id)
      expect(row.answer_example, `設問の葉 ${leaf.id} の解答例が違う`).toBe(answers[leaf.id].text)
      expect(JSON.parse(row.answer_alts_json ?? 'null'), `設問の葉 ${leaf.id} の別解が違う`).toEqual(answers[leaf.id].alternatives)
      expect(row.answer_note ?? null, `設問の葉 ${leaf.id} の備考が違う`).toBe(answers[leaf.id].note ?? null)
      expect(row.answer_form).toBe(leaf.answer_form)
    }
  })

  // @covers REQ-711#choose-carried
  it('設問の葉の選ぶ数の決まりが投入に入り、事例のファイルで 2 つ以上を選べる葉は many で、欄の無い選択の葉は one で入る', () => {
    s1()
    const many = `${CASE_2}-s2`
    const out = `${ws.data}/seed_pm_choose.sql`
    try {
      editPm(`pm/cases/${EXAM}_pm02.json`, (c) => {
        const leaf = nodesOf(c.items).find((i: PmItem) => i.id === many)
        expect(leaf?.answer_form, '仕込み: 問2 の設問2 が選択の設問の葉でない').toBe('choice')
        if (leaf) Object.assign(leaf, { choose: 'many' })
      })
      editPm(ANSWERS, (a) => {
        a.answers[many].text = 'ア，ウ'
      })
      const built = buildSeed(ws, ['--out', out])
      ok(built, '2 つ以上を選べる葉を持つ投入の組み立て')
      const db = seededDbFile(ws, 'choose', ws.readText(out))
      expect(one(db, 'SELECT choose FROM pm_items WHERE id = ?', many)?.choose, '2 つ以上を選べる葉が many で入らない').toBe('many')
      const others = casesOf().flatMap((c) => leavesOf(c.items)).filter((l) => l.answer_form === 'choice' && l.id !== many && !('choose' in l))
      expect(others.length, '仕込み: 欄の無い選択の葉が無い').toBeGreaterThan(0)
      for (const l of others) expect(one(db, 'SELECT choose FROM pm_items WHERE id = ?', l.id)?.choose, `欄の無い選択の葉 ${l.id} が one で入らない`).toBe('one')
    } finally {
      layPm(ws)
    }
  })

  // @covers REQ-711#answers-of-cases-only
  it('解答例のファイルが事例のファイルの無い問番号（問 4）の解答例を持っても、その解答例は投入に入らない', () => {
    const out = `${ws.data}/seed_pm_unimported_answers.sql`
    const unimported = [`${EXAM}-pm04-s1`, `${EXAM}-pm04-s2-a`]
    layPm(ws)
    expect(ws.readJson(pmRel(`pm/cases/${EXAM}_pm03.json`)).id, '仕込み: 問 3 の事例が無い').toBe(CASE_3)
    expect(fs.existsSync(ws.abs(pmRel(`pm/cases/${EXAM}_pm04.json`))), '仕込み: 問 4 の事例のファイルがある').toBe(false)
    editPm(ANSWERS, (a) => {
      for (const id of unimported) a.answers[id] = { text: `${id} の解答例`, alternatives: [], note: '順不同' }
    })
    let built: Out
    try {
      built = buildSeed(ws, ['--out', out])
    } finally {
      layPm(ws)
    }
    ok(built, '取り込んでいない事例の解答例を持つ投入の組み立て')
    const sql = ws.readText(out)
    for (const id of unimported) expect(sql.includes(id), `取り込んでいない事例の解答例 ${id} が投入に入った`).toBe(false)
    const db = seededDbFile(ws, 'unimported', sql)
    expect(all(db, "SELECT id FROM pm_items WHERE id LIKE ?", `${EXAM}-pm04-%`), '問 4 の設問の行が入った').toEqual([])
    expect(all(db, 'SELECT id FROM pm_cases ORDER BY id').map((r) => r.id)).toEqual([CASE_1, CASE_2, CASE_3])
  })

  // @covers REQ-711#answers-from-own-round
  it('2 つの回の同じ問番号の事例を組み立てると、どちらの事例の設問の葉も、その事例の回の解答例のファイルの値で入る', () => {
    const out = `${ws.data}/seed_pm_two_rounds.sql`
    const other = '2024r06a'
    const otherCase = `${other}-pm01`
    const answers = answersOf()
    const original = casesOf().find((c) => c.id === CASE_1)!
    const renamed = JSON.parse(JSON.stringify(original).split(CASE_1).join(otherCase))
    renamed.exam = other
    const otherAnswers = Object.fromEntries(
      leavesOf(original.items).map((l) => [l.id.replace(CASE_1, otherCase), { ...answers[l.id], text: `${answers[l.id].text}（前の回）` }]),
    )
    layPm(ws)
    let built: Out
    try {
      ws.writeJson(pmRel(`pm/cases/${other}_pm01.json`), renamed)
      ws.writeJson(pmRel(`pm/answers/${other}.json`), { exam: other, answers: otherAnswers })
      ws.writeJson(pmRel(`pm/reviews/${other}.json`), { exam: other, reviews: { [otherCase]: fixtureJson(REVIEWS).reviews[CASE_1] } })
      for (const f of renamed.figures as Json[]) {
        if (!f.box) continue
        fs.mkdirSync(path.dirname(ws.abs(figureImage(ws, otherCase, f.id))), { recursive: true })
        fs.copyFileSync(ws.abs(figureImage(ws, CASE_1, f.id)), ws.abs(figureImage(ws, otherCase, f.id)))
      }
      built = buildSeed(ws, ['--out', out])
    } finally {
      layPm(ws)
    }
    ok(built, '2 つの回の同じ問番号の事例を持つ投入の組み立て')
    const db = seededDbFile(ws, 'two_rounds', ws.readText(out))
    expect(all(db, 'SELECT id FROM pm_cases WHERE number = 1 ORDER BY id').map((r) => r.id), '仕込み: 2 つの回の問 1 が入っていない').toEqual([otherCase, CASE_1])
    for (const leaf of leavesOf(original.items)) {
      expect(one(db, 'SELECT answer_example FROM pm_items WHERE id = ?', leaf.id).answer_example, `${leaf.id} の解答例がその回の解答例のファイルの値でない`).toBe(answers[leaf.id].text)
      const twin = leaf.id.replace(CASE_1, otherCase)
      expect(one(db, 'SELECT answer_example FROM pm_items WHERE id = ?', twin).answer_example, `${twin} の解答例がその回の解答例のファイルの値でない`).toBe(otherAnswers[twin].text)
    }
  })

  // @covers REQ-711#figures
  it('事例の図表は、画像を指す図は配信の画像のパスと、文字の表は文字の表と、それぞれ文字の説明と一緒に入る', () => {
    const db = s1DbFile()
    const c = casesOf().find((x) => x.id === CASE_1)!
    const fig = c.figures.find((f: Json) => f.id === 'fig1')
    const tbl = c.figures.find((f: Json) => f.id === 'tbl1')
    const figRow = one(db, 'SELECT label, image, table_md, description FROM pm_case_figures WHERE case_id = ? AND id = ?', CASE_1, 'fig1')
    expect(figRow, '図1 の行が無い').toBeTruthy()
    expect(figRow.label).toBe(fig.label)
    expect(figRow.description).toBe(fig.description)
    expect(`public${figRow.image}`, '図の画像のパスが配信の置き場の画像を指していない').toBe(figureImage(ws, CASE_1, 'fig1'))
    const tblRow = one(db, 'SELECT label, image, table_md, description FROM pm_case_figures WHERE case_id = ? AND id = ?', CASE_1, 'tbl1')
    expect(tblRow, '表1 の行が無い').toBeTruthy()
    expect(tblRow).toMatchObject({ label: tbl.label, table_md: tbl.table_md, description: tbl.description })
  })

  // @covers REQ-711#reviews
  it('出題趣旨と採点講評の要約が、要約であることの印と一緒に入る', () => {
    const db = s1DbFile()
    const review = fixtureJson(REVIEWS).reviews[CASE_1]
    const row = one(db, 'SELECT intent, review, source FROM pm_case_reviews WHERE case_id = ?', CASE_1)
    expect(row, '事例の出題趣旨と採点講評の要約の行が無い').toBeTruthy()
    expect(row.intent).toBe(review.intent)
    expect(row.review).toBe(review.review)
    expect(String(row.source), '要約であることの印が無い').toContain('要約')
  })

  // @covers REQ-711#review-not-yet-published
  it('採点講評の要約の無い事例は、出題趣旨の要約だけが入り、採点講評の欄が空になる', () => {
    const db = s1DbFile()
    const review = fixtureJson(REVIEWS).reviews[CASE_2]
    expect(review.review, '仕込み: 採点講評の要約がある').toBeNull()
    const row = one(db, 'SELECT intent, review FROM pm_case_reviews WHERE case_id = ?', CASE_2)
    expect(row, '事例の出題趣旨の要約の行が無い').toBeTruthy()
    expect(row.intent).toBe(review.intent)
    expect(row.review ?? null, '採点講評の欄が空でない').toBeNull()
  })

  // @covers REQ-711#explanations-and-topic-links
  it('午後の解説と採点の観点と、午後の解説が結ぶ午前の論点との結び付きが入る', () => {
    const db = s1DbFile()
    for (const c of casesOf()) {
      const items = fixtureJson(`pm/explanations/${c.id}.json`).items as Record<string, Json>
      for (const [itemId, e] of Object.entries(items)) {
        const row = one(db, 'SELECT where_to_read_json, reasoning, points_json, pitfalls_json FROM pm_explanations WHERE item_id = ?', itemId)
        expect(row, `設問の葉 ${itemId} の午後の解説の行が無い`).toBeTruthy()
        expect(row.reasoning).toBe(e.reasoning)
        expect(JSON.parse(row.where_to_read_json)).toEqual(e.where_to_read)
        expect(JSON.parse(row.points_json)).toEqual(e.points)
        expect(JSON.parse(row.pitfalls_json)).toEqual(e.pitfalls)
        const topics = all(db, 'SELECT topic_id FROM pm_item_topics WHERE item_id = ? ORDER BY position', itemId).map((r) => r.topic_id)
        expect(topics, `設問の葉 ${itemId} の論点との結び付きが違う`).toEqual(e.topics)
      }
    }
  })

  // @covers REQ-711#guides
  it('午後の分野ごとの解き方の教材が入る', () => {
    const db = s1DbFile()
    const guide = fixtureJson('pm/guides/security.json')
    const row = one(db, 'SELECT field, overview, body FROM pm_guides WHERE field = ?', guide.field)
    expect(row, '解き方の教材の行が無い').toMatchObject({ field: guide.field, overview: guide.overview, body: guide.body })
  })

  // @covers REQ-711#no-pm-section-unchanged
  it('午後の区分を持たない学び（IT パスポート）の投入は、午後の表への文を持たない', () => {
    const ip = pmWorkspace('ip')
    const built = buildSeed(ip)
    ok(built, 'IT パスポートの投入の組み立て')
    const sql = ip.readText(`${ip.data}/seed.sql`)
    expect(sql.split('\n').filter((l) => PM_STATEMENT.test(l)), '午後の表への文がある').toEqual([])
    expect(built.json?.pmCases ?? 0, '午後の事例の数が 0 でない').toBe(0)
  })
})

describe('UC-027 午後の投入を前の投入と利用者の午後の記録がある DB に流す（REQ-712）', () => {
  const USER_RECORDS = [
    "INSERT INTO users (id, email, name, password_hash, role) VALUES ('u-pm', 'u-pm@example.com', '学ぶ人', '-', 'MEMBER');",
    `INSERT INTO pm_attempts (id, user_id, case_id, status) VALUES ('att-1', 'u-pm', '${CASE_3}', 'scored');`,
    `INSERT INTO pm_attempt_answers (attempt_id, item_id, answer_text, self_score) VALUES ('att-1', '${CASE_3}-s2', '経路の設定の誤り', 2);`,
    `INSERT INTO pm_attempts (id, user_id, case_id, status) VALUES ('att-2', 'u-pm', '${CASE_1}', 'answering');`,
    `INSERT INTO pm_attempt_answers (attempt_id, item_id, answer_text) VALUES ('att-2', '${CASE_1}-s2-1', '証明書');`,
  ].join('\n')

  let flowed = ''
  let withRecords = ''
  let onlyNext = ''
  const flowedDb = () => (flowed ||= seededDbFile(ws, 'flowed', s1(), s2()))
  const recordsDb = () => (withRecords ||= seededDbFile(ws, 'records', s1(), USER_RECORDS, s2()))
  const nextDb = () => (onlyNext ||= seededDbFile(ws, 'next', s2()))

  // @covers REQ-712#content-rows-updated
  it('本文と解答例を直した事例を流すと、同じ ID の行が今の内容になり、今の投入に無いことの印が下りたままで、行の数が増えない', () => {
    const db = flowedDb()
    const body = one(db, 'SELECT body FROM pm_cases WHERE id = ?', CASE_1).body as string
    expect(body.endsWith(EDITED_BODY_LINE), '事例の本文が今の投入の内容でない').toBe(true)
    expect(one(db, 'SELECT answer_example FROM pm_items WHERE id = ?', `${CASE_1}-s2-1`).answer_example, '解答例が今の投入の内容でない').toBe(EDITED_ANSWER)
    expect(one(db, 'SELECT COUNT(*) AS n FROM pm_cases WHERE id = ?', CASE_1).n, '同じ ID の事例の行が増えた').toBe(1)
    const nodes = casesOf().flatMap((c) => nodesOf(c.items)).length
    expect(one(db, 'SELECT COUNT(*) AS n FROM pm_items').n, '設問の行の数が増えた').toBe(nodes)
    expect(one(db, 'SELECT COUNT(*) AS n FROM pm_cases').n, '事例の行の数が増えた').toBe(3)
    expect(one(db, 'SELECT retired FROM pm_cases WHERE id = ?', CASE_1).retired, '今の投入に在る事例に印が立った').toBe(0)
    expect(all(db, 'SELECT id FROM pm_items WHERE case_id = ? AND retired <> 0', CASE_1), '今の投入に在る設問に印が立った').toEqual([])
  })

  // @covers REQ-712#removed-case-kept
  it('今の投入から無くなった事例と設問の行が、今の投入に無いことの印を立てて残る', () => {
    expect(s2().includes(`'${CASE_3}'`), '仕込み: 次の投入に問 3 が残っている').toBe(false)
    const db = flowedDb()
    const c3 = casesOf().find((c) => c.id === CASE_3)!
    expect(one(db, 'SELECT id FROM pm_cases WHERE id = ?', CASE_3), '無くなった事例の行が消えた').toBeTruthy()
    const ids = all(db, 'SELECT id FROM pm_items WHERE case_id = ? ORDER BY id', CASE_3).map((r) => r.id)
    expect(ids, '無くなった事例の設問の行が消えた').toEqual(nodesOf(c3.items).map((i) => i.id).sort())
    expect(one(db, 'SELECT retired FROM pm_cases WHERE id = ?', CASE_3).retired, '無くなった事例に今の投入に無いことの印が立っていない').toBe(1)
    expect(all(db, 'SELECT id FROM pm_items WHERE case_id = ? AND retired <> 1', CASE_3), '無くなった事例の設問に今の投入に無いことの印が立っていない').toEqual([])
  })

  // @covers REQ-712#returned-case-unmarked
  it('前の投入で無くなり印の立った事例を今の投入に戻して流すと、その事例と設問の行の印が下りる', () => {
    const marked = flowedDb()
    expect(one(marked, 'SELECT retired FROM pm_cases WHERE id = ?', CASE_3)?.retired, '仕込み: 無くなった事例に印が立っていない').toBe(1)
    const db = seededDbFile(ws, 'returned', s1(), s2(), s1())
    expect(one(db, 'SELECT retired FROM pm_cases WHERE id = ?', CASE_3).retired, '戻した事例の印が下りていない').toBe(0)
    const items = all(db, 'SELECT id, retired FROM pm_items WHERE case_id = ? ORDER BY id', CASE_3)
    expect(items.length, '戻した事例の設問の行が無い').toBeGreaterThan(0)
    expect(items.filter((r) => r.retired !== 0), '戻した事例の設問の印が下りていない').toEqual([])
    expect(one(db, 'SELECT COUNT(*) AS n FROM pm_cases').n, '事例の行の数が増えた').toBe(3)
  })

  // @covers REQ-712#user-records-kept
  it('利用者の午後の記録と、記録が指す事例と設問の行が残り、外部キーの検査が通る', () => {
    const db = recordsDb()
    expect(all(db, 'SELECT id, case_id, status FROM pm_attempts ORDER BY id'), '取り組みの行が消えた').toEqual([
      { id: 'att-1', case_id: CASE_3, status: 'scored' },
      { id: 'att-2', case_id: CASE_1, status: 'answering' },
    ])
    expect(all(db, 'SELECT attempt_id, item_id, answer_text FROM pm_attempt_answers ORDER BY attempt_id'), '午後の答えの行が消えた').toEqual([
      { attempt_id: 'att-1', item_id: `${CASE_3}-s2`, answer_text: '経路の設定の誤り' },
      { attempt_id: 'att-2', item_id: `${CASE_1}-s2-1`, answer_text: '証明書' },
    ])
    expect(one(db, 'SELECT id FROM pm_items WHERE id = ?', `${CASE_3}-s2`), '記録が指す設問の行が消えた').toBeTruthy()
    expect(all(db, 'PRAGMA foreign_key_check'), '外部キーの検査が通らない').toEqual([])
  })

  // @covers REQ-712#derived-rows-replaced
  it('前の投入にあり今の投入に無い事例の図表・午後の解説・論点との結び付きの行が残らない', () => {
    const before = s1DbFile()
    expect(one(before, 'SELECT COUNT(*) AS n FROM pm_case_figures WHERE case_id = ?', CASE_3).n, '仕込み: 前の投入に問 3 の事例の図表が無い').toBeGreaterThan(0)
    expect(one(before, "SELECT COUNT(*) AS n FROM pm_explanations WHERE item_id LIKE ?", `${CASE_2}-%`).n, '仕込み: 前の投入に問 2 の午後の解説が無い').toBeGreaterThan(0)
    expect(one(before, 'SELECT COUNT(*) AS n FROM pm_item_topics WHERE item_id = ? AND topic_id = 209', `${CASE_1}-s1-a`).n, '仕込み: 前の投入に論点 209 との結び付きが無い').toBe(1)
    const db = flowedDb()
    const next = nextDb()
    const tables: [string, string][] = [
      ['pm_case_figures', 'SELECT case_id, id, label, image, table_md, description FROM pm_case_figures ORDER BY case_id, id'],
      ['pm_explanations', 'SELECT item_id, reasoning FROM pm_explanations ORDER BY item_id'],
      ['pm_item_topics', 'SELECT item_id, topic_id FROM pm_item_topics ORDER BY item_id, topic_id'],
    ]
    for (const [table, sql] of tables) expect(all(db, sql), `${table} に今の投入に無い行が残った`).toEqual(all(next, sql))
    expect(one(db, 'SELECT COUNT(*) AS n FROM pm_case_figures WHERE case_id = ?', CASE_3).n, '無くなった事例の図表が残った').toBe(0)
    expect(one(db, "SELECT COUNT(*) AS n FROM pm_explanations WHERE item_id LIKE ?", `${CASE_2}-%`).n, '無くなった午後の解説が残った').toBe(0)
    expect(one(db, 'SELECT COUNT(*) AS n FROM pm_item_topics WHERE item_id = ? AND topic_id = 209', `${CASE_1}-s1-a`).n, '無くなった論点との結び付きが残った').toBe(0)
  })
})

describe('UC-027 午後の結び付きは論点の出題頻度に数えない（REQ-713）', () => {
  let withPmDb = ''
  let noPmDb = ''
  const dbs = () => {
    withPmDb ||= s1DbFile()
    noPmDb ||= seededDbFile(ws, 'nopm', noPm())
    return [withPmDb, noPmDb]
  }

  // @covers REQ-713#frequency-unchanged
  it('午後の解説が午前の論点に結び付いても、その論点の出題頻度は午後を除いて組み立てた投入と同じ', () => {
    const [withPm, without] = dbs()
    expect(all(withPm, 'SELECT topic_id FROM pm_item_topics').length, '仕込み: 午後の解説が論点に結び付いていない').toBeGreaterThan(0)
    const sql = 'SELECT id, question_count FROM topics ORDER BY id'
    expect(all(withPm, sql), '論点の出題頻度が変わった').toEqual(all(without, sql))
  })

  // @covers REQ-713#topic-questions-unchanged
  it('論点に紐づく過去問の行は、午後を除いて組み立てた投入と同じ', () => {
    const [withPm, without] = dbs()
    expect(all(withPm, 'SELECT topic_id FROM pm_item_topics').length, '仕込み: 午後の解説が論点に結び付いていない').toBeGreaterThan(0)
    const sql = 'SELECT topic_id, question_id, is_primary FROM topic_questions ORDER BY topic_id, question_id'
    expect(all(withPm, sql), '論点に紐づく過去問が変わった').toEqual(all(without, sql))
  })
})

describe('UC-027 流す前の投入の検査は、午後の問題を示して失敗で終える（REQ-714）', () => {
  function checkTampered(name: string, sql: string): Out {
    const rel = `${ws.data}/seed_pm_${name}.sql`
    ws.writeText(rel, sql)
    return checkSeed(ws, ['--sql', rel])
  }
  const expectProblem = (r: Out, hints: string[], label: string) => {
    expect(r.status, `${label}: 問題があるのに終了 1 で終わらない:\n${r.out.slice(0, 4000)}`).toBe(1)
    expect(hints.some((h) => r.out.includes(h)), `${label}: 問題を示していない（${hints.join('・')} のどれも出力に無い）:\n${r.out.slice(0, 4000)}`).toBe(true)
  }

  // @covers REQ-714#clean-pm-seed-passes
  it('組み立てたままの午後を含む投入は、問題を示さずに終了 0 で終える', () => {
    expect(s1().split('\n').some((l) => PM_STATEMENT.test(l)), '仕込み: 投入に午後の表への文が無い').toBe(true)
    const r = checkSeed(ws)
    expect(r.status, `問題の無い投入で失敗した:\n${r.out.slice(0, 4000)}`).toBe(0)
  })

  // @covers REQ-714#pm-citation
  it('事例の出典の問番号を書き換えた投入は、その事例を問題として示して終了 1 で終える', () => {
    const citation = one(s1DbFile(), 'SELECT citation FROM pm_cases WHERE id = ?', CASE_1).citation as string
    expect(citation, '仕込み: 出典に問番号が無い').toMatch(/問1(?![0-9])/)
    const wrong = citation.replace(/問1(?![0-9])/, '問2')
    const sql = s1().split(citation).join(wrong)
    expect(sql, '仕込み: 出典を書き換えられない').not.toBe(s1())
    expectProblem(checkTampered('citation', sql), [CASE_1], '事例の出典')
  })

  // @covers REQ-714#pm-exam-label-missing
  it('年度ラベルが登録されていない回の事例を含む投入（出典に年度ラベルの代わりに回の ID が出る投入）は、その回を問題として示して終了 1 で終える', () => {
    const citation = one(s1DbFile(), 'SELECT citation FROM pm_cases WHERE id = ?', CASE_1).citation as string
    const labelsRel = `${ws.data}/exam_labels.json`
    const labels = ws.readJson(labelsRel) as Record<string, string>
    const label = labels[EXAM]
    expect(label && citation.includes(label), `仕込み: 出典に回 ${EXAM} の年度ラベルが無い: ${citation}`).toBe(true)
    const lines = s1().split('\n').map((l) => (/pm_cases/.test(l) ? l.split(label).join(EXAM) : l))
    const sql = lines.join('\n')
    expect(sql, '仕込み: 出典の年度ラベルを回の ID に置き換えられない').not.toBe(s1())
    const { [EXAM]: _dropped, ...rest } = labels
    try {
      ws.writeJson(labelsRel, rest)
      const r = checkTampered('exam_label', sql)
      expect(r.status, `年度ラベルの無い回で終了 1 で終わらない:\n${r.out.slice(0, 4000)}`).toBe(1)
      expect(new RegExp(`${EXAM}(?!-)`).test(r.out), `回 ${EXAM} を問題として示していない:\n${r.out.slice(0, 4000)}`).toBe(true)
    } finally {
      ws.writeJson(labelsRel, labels)
    }
  })

  // @covers REQ-714#pm-figure-missing
  it('事例の図表が指す画像を配信の置き場から 1 枚外すと、その画像を問題として示して終了 1 で終える', () => {
    s1()
    const rel = figureImage(ws, CASE_1, 'fig1')
    const saved = fs.readFileSync(ws.abs(rel))
    fs.rmSync(ws.abs(rel))
    try {
      expectProblem(checkSeed(ws), [`${CASE_1}-fig1.png`], '事例の図表の画像')
    } finally {
      fs.writeFileSync(ws.abs(rel), saved)
    }
  })

  // @covers REQ-714#leaf-without-answer
  it('設問の葉の解答例を 1 つ空にした投入は、その設問の葉を問題として示して終了 1 で終える', () => {
    const leaf = `${CASE_1}-s3`
    const text = answersOf()[leaf].text
    expect(s1().split(text).length - 1, '仕込み: 解答例の文が投入にちょうど 1 か所でない').toBe(1)
    expectProblem(checkTampered('empty_answer', s1().split(text).join('')), [leaf], '解答例の無い設問の葉')
  })

  // @covers REQ-714#pm-topic-link-unknown
  it('午後の論点との結び付きの 1 行の論点の ID を投入の論点の表に無い ID に書き換えた投入は、その論点の ID を問題として示して終了 1 で終える', () => {
    const unknown = 999999
    expect(one(s1DbFile(), 'SELECT COUNT(*) AS n FROM topics WHERE id = ?', unknown).n, '仕込み: 論点の表に書き換え先の ID がある').toBe(0)
    const link = new RegExp(`('${CASE_1}-s1-a'\\s*,\\s*)206(?![0-9])`)
    const lines = s1().split('\n')
    const at = lines.findIndex((l) => /pm_item_topics/.test(l) && link.test(l))
    expect(at, '仕込み: 投入に論点 206 との結び付きの行が無い').toBeGreaterThanOrEqual(0)
    lines[at] = lines[at].replace(link, `$1${unknown}`)
    expectProblem(checkTampered('topic_link', lines.join('\n')), [String(unknown)], '論点の表に無い論点を指す結び付き')
  })

  // @covers REQ-714#pm-user-data-write
  it('利用者の午後の記録の表に書き込む文を含む投入は、その表を問題として示して終了 1 で終える', () => {
    const sql = `${s1()}\nINSERT INTO pm_attempts (id, user_id, case_id, status) VALUES ('att-x', 'u-1', '${CASE_1}', 'answering');\n`
    expectProblem(checkTampered('user_records', sql), ['pm_attempts'], '利用者の午後の記録の表への書き込み')
  })
})

describe('UC-027 流したあとの DB の午後の表の行の数を投入と突き合わせる（REQ-715）', () => {
  // @covers REQ-715#pm-tables-match
  it('午後の表の行の数が投入と同じ DB は、終了 0 で終える', () => {
    expect(one(s1DbFile(), 'SELECT COUNT(*) AS n FROM pm_cases').n, '仕込み: 投入に午後の事例が無い').toBe(3)
    const r = verifySeed(ws, s1DbFile())
    expect(r.status, `食い違いの無い DB で失敗した:\n${r.out.slice(0, 4000)}`).toBe(0)
  })

  // @covers REQ-715#pm-table-short
  it('1 つの午後の表の行が投入より少ない DB は、その表と両方の数を示して終了 1 で終える', () => {
    const db = seededDbFile(ws, 'short', s1())
    const n = one(db, 'SELECT COUNT(*) AS n FROM pm_explanations').n as number
    withDbFile(db, (d) => d.exec(`DELETE FROM pm_explanations WHERE item_id = '${CASE_1}-s3'`))
    const r = verifySeed(ws, db)
    expect(r.status, `行の足りない DB で終了 1 にならない:\n${r.out.slice(0, 4000)}`).toBe(1)
    const lines = r.out.split('\n').filter((l) => l.includes('pm_explanations'))
    expect(lines.length, `足りない表を示していない:\n${r.out.slice(0, 4000)}`).toBeGreaterThan(0)
    expect(lines.some((l) => new RegExp(`(?<![0-9])${n}(?![0-9])`).test(l) && new RegExp(`(?<![0-9])${n - 1}(?![0-9])`).test(l)), `投入と DB の行の数（${n}・${n - 1}）を示していない:\n${lines.join('\n')}`).toBe(true)
  })

  // @covers REQ-715#removed-rows-not-mismatch
  it('今の投入から無くなった事例の行が残り、DB の行が投入より多い表は失敗にしない', () => {
    s2()
    const db = seededDbFile(ws, 'more', s1(), s2())
    expect(one(db, 'SELECT COUNT(*) AS n FROM pm_cases').n, '仕込み: 無くなった事例の行が DB に残っていない').toBe(3)
    const r = verifySeed(ws, db, ['--sql', S2(ws)])
    expect(r.status, `DB の行が多いだけで失敗した:\n${r.out.slice(0, 4000)}`).toBe(0)
  })

  // @covers REQ-715#seed-without-pm-skipped
  it('午後の表を書かない投入は、DB の午後の表を比べない', () => {
    const sql = noPm()
    expect(sql.split('\n').filter((l) => PM_STATEMENT.test(l)), '仕込み: 午後を除いた投入に午後の表への文がある').toEqual([])
    const db = seededDbFile(ws, 'nopm_verify', sql)
    const r = verifySeed(ws, db, ['--sql', NO_PM(ws)])
    expect(r.status, `午後の表を書かない投入の突き合わせが失敗した:\n${r.out.slice(0, 4000)}`).toBe(0)
    expect(r.queries.filter((q) => /\bpm_\w+/.test(q)), 'DB の午後の表を見た').toEqual([])
  })
})

describe('UC-027 午後の物が午後の教材の門の止める理由に当たれば、投入を書き出さずに止める（REQ-754）', () => {
  const stoppedOut = (name: string) => `${ws.data}/seed_pm_stop_${name}.sql`
  function buildWith(name: string, change: () => void): Out {
    layPm(ws)
    change()
    try {
      return buildSeed(ws, ['--out', stoppedOut(name)])
    } finally {
      layPm(ws)
    }
  }
  const dropAnswer = () =>
    editPm(ANSWERS, (a) => {
      delete a.answers[`${CASE_1}-s2-1`]
    })
  const expectStopped = (r: Out, name: string, label: string) => {
    expect(r.status, `${label}: 止めずに終えた:\n${r.out.slice(0, 4000)}`).not.toBe(0)
    expect(r.json?.error?.code, `${label}: ToolError の code が CONFLICT でない:\n${r.out.slice(0, 4000)}`).toBe('CONFLICT')
    expect(fs.existsSync(ws.abs(stoppedOut(name))), `${label}: 投入を書き出した`).toBe(false)
  }

  // @covers REQ-754#pm-stop-without-writing
  it('解答例の無い設問の葉が 1 つある事例（ほかの事例は通る）の学びでは、投入を書き出さない', () => {
    const before = fs.statSync(ws.abs(S1(ws))).mtimeMs
    expectStopped(buildWith('answer', dropAnswer), 'answer', '解答例の無い設問の葉')
    expect(fs.statSync(ws.abs(S1(ws))).mtimeMs, '学びの置き場の投入を書き換えた').toBe(before)
  })

  // @covers REQ-754#pm-show-file-and-reason
  it('解答例の無い設問の葉が 1 つある事例の学びでは、止めた事例のファイルと理由の種類を示す', () => {
    const r = buildWith('answer_shown', dropAnswer)
    expect(r.status, `止めずに終えた:\n${r.out.slice(0, 4000)}`).not.toBe(0)
    expect([`${EXAM}_pm01.json`, `${EXAM}.json`].some((f) => r.out.includes(f)), `止めたファイルを示していない:\n${r.out.slice(0, 4000)}`).toBe(true)
    expect(r.out, '止めた理由の種類を示していない').toContain('answerMismatch')
  })

  // @covers REQ-754#pm-explanation-stop
  it('事例に無い見出しを読む所に持つ午後の解説がある学びでは、投入を書き出さない', () => {
    const r = buildWith('explanation', () =>
      editPm(`pm/explanations/${CASE_1}.json`, (e) => {
        e.items[`${CASE_1}-s3`].where_to_read = [{ heading: '本文に無い見出し' }]
      }),
    )
    expectStopped(r, 'explanation', '本文に無い見出しの午後の解説')
  })

  // @covers REQ-754#pm-warning-only-not-stopped
  it('問番号がそろっていない回の警告だけが当たる学びは、投入を書き出す', () => {
    const numbers = casesOf().map((c) => c.number)
    expect(numbers.length, '仕込み: 回の問番号がそろっている').toBeLessThan(11)
    const r = buildWith('warning_only', () => {})
    ok(r, '警告だけの学びの投入の組み立て')
    expect(fs.existsSync(ws.abs(stoppedOut('warning_only'))), '投入を書き出していない').toBe(true)
    expect(r.json?.pmCases).toBe(numbers.length)
  })
})
