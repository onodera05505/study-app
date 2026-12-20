import type { DatabaseSync } from 'node:sqlite'
import { describe, expect, it } from 'vitest'
import {
  ANSWER_FIELDS,
  CASE,
  CASE_ID,
  MODIFIED_CASE,
  S1,
  S1A,
  S2,
  S3,
  S3_1,
  S3_1B,
  S3_2,
  SECRET_TEXTS,
  keysDeep,
  ok,
  openCase,
  pmWorld,
  putPmCase,
  retireCase,
  stringsDeep,
  type CaseSpec,
  type FigureSpec,
  type ItemSpec,
  type Json,
} from './UC-046_fixture'

const S3_3 = `${CASE_ID}-s3-3`

function putTopicWithQuestions(db: DatabaseSync, topicId: number, term: string, questions: number) {
  db.prepare('INSERT OR IGNORE INTO syllabus_items (id, name, field, major_no, major, middle_no, middle) VALUES (?, ?, ?, ?, ?, ?, ?)').run(
    5,
    '情報セキュリティ対策',
    'テクノロジ系',
    3,
    '技術要素',
    12,
    'セキュリティ',
  )
  db.prepare('INSERT INTO topics (id, term, syllabus_item_id, is_new, explanation, detail, question_count) VALUES (?, ?, ?, 0, ?, NULL, ?)').run(
    topicId,
    term,
    5,
    `${term} の短い説明です。`,
    questions,
  )
  for (let n = 1; n <= questions; n++) {
    const qid = `2024r06a-${topicId}-${n}`
    db.prepare(
      'INSERT INTO past_questions (id, exam, exam_label, number, text, choices, answer, has_figure, figure_description, citation, modified, figure_image, content_key) VALUES (?, ?, ?, ?, ?, ?, ?, 0, NULL, ?, 0, NULL, ?)',
    ).run(qid, '2024r06a', '令和6年度 秋期', (topicId - 400) * 10 + n, `問${n} の本文`, JSON.stringify({ ア: 'a', イ: 'b', ウ: 'c', エ: 'd' }), 'ア', `令和6年度 秋期 問${n}`, `ck-${qid}`)
    db.prepare('INSERT INTO topic_questions (topic_id, question_id, is_primary) VALUES (?, ?, 1)').run(topicId, qid)
  }
}

const linked = (topicId: number): CaseSpec => ({
  ...CASE,
  items: CASE.items.map((i) => (i.leaf?.explanation ? { ...i, leaf: { ...i.leaf, explanation: { ...i.leaf.explanation, topics: [topicId] } } } : i)),
})

async function topicViews(withLink: boolean): Promise<{ detail: Json; list: Json; me: Json }> {
  const w = await pmWorld({ cases: [] })
  putTopicWithQuestions(w.db, 412, 'WAF', 3)
  putTopicWithQuestions(w.db, 413, 'IDS', 2)
  putPmCase(w.db, withLink ? linked(412) : CASE)
  return {
    detail: await ok(w, 'GET', '/api/topics/412'),
    list: await ok(w, 'GET', '/api/topics'),
    me: (await w.call('GET', '/api/me')).json,
  }
}

describe('UC-046 事例を開く', () => {
  // @covers REQ-724#citation-first
  it('事例の応答は出典を持ち、原本から変えていない事例は一部改変を付けず、変えた事例は一部改変を付ける', async () => {
    const w = await pmWorld()
    const plain = await openCase(w, CASE_ID)
    expect(plain.citation).toBe(CASE.citation)
    expect(plain.modified).toBe(false)
    const changed = await openCase(w, MODIFIED_CASE.id)
    expect(changed.citation).toBe(MODIFIED_CASE.citation)
    expect(changed.modified, '原本から変えた事例に一部改変が付いていない').toBe(true)
  })

  // @covers REQ-724#body-and-figures
  it('事例の応答は本文と事例の図表を返し、文字の表と画像の両方を持つ図表は両方を、画像だけの図は画像を、文字の表だけの表は文字の表を、それぞれ説明とともに返す', async () => {
    const both: FigureSpec = { id: 'fig2', label: '図2', position: 3, image: '/figures/ap/pm/2025r07a-pm01-fig2.png', tableMd: '| 経路 | 機器 |\n| --- | --- |\n| 前段 | 検査装置 |', description: '前段の機器の経路を表にした図' }
    const w = await pmWorld({ cases: [{ ...CASE, figures: [...CASE.figures, both] }] })
    const c = await openCase(w)
    expect(c.body).toBe(CASE.body)
    expect(c.figures).toEqual([
      { id: 'fig1', label: '図1', image: '/figures/ap/pm/2025r07a-pm01-fig1.png', tableMd: null, description: CASE.figures[0].description },
      { id: 'tbl1', label: '表1', image: null, tableMd: CASE.figures[1].tableMd, description: CASE.figures[1].description },
      { id: 'fig2', label: '図2', image: both.image, tableMd: both.tableMd, description: both.description },
    ])
  })

  // @covers REQ-724#item-tree
  it('設問の木が層と並びの順に平らに返り、設問の葉だけが答えの形と字数の指定を持ち、選択の設問の葉だけが解答群と選ぶ数の決まり（欄の無い葉は one）を持つ', async () => {
    const many: ItemSpec = {
      id: S3_3,
      parentId: S3,
      level: 2,
      label: '(3)',
      position: 3,
      prompt: '当てはまる対策を解答群の中から全て選べ。',
      leaf: {
        answerForm: 'choice',
        charLimit: null,
        choices: { ア: '入力値の検査', イ: '通信の暗号化', ウ: '操作の記録', エ: '権限の分離' },
        choose: 'many',
        answerExample: 'ア，ウ',
        alternatives: [],
        explanation: null,
      },
    }
    const w = await pmWorld({ cases: [{ ...CASE, items: [...CASE.items, many] }] })
    const c = await openCase(w)
    expect(c.items.map((i: Json) => [i.id, i.parentId, i.level])).toEqual([
      [S1, null, 1],
      [S1A, S1, 2],
      [S2, null, 1],
      [S3, null, 1],
      [S3_1, S3, 2],
      [S3_1B, S3_1, 3],
      [S3_2, S3, 2],
      [S3_3, S3, 2],
    ])
    const byId = Object.fromEntries(c.items.map((i: Json) => [i.id, i]))
    for (const parent of [S1, S3, S3_1]) {
      expect(byId[parent].answerForm, `${parent} は子を持つのに答えの形を持つ`).toBeNull()
      expect(byId[parent].charLimit).toBeNull()
      expect(byId[parent].choices).toBeNull()
      expect(byId[parent].choose, `${parent} は子を持つのに選ぶ数の決まりを持つ`).toBeNull()
    }
    expect(byId[S1A]).toMatchObject({ label: 'a', answerForm: 'blank', charLimit: null, choices: null, choose: null })
    expect(byId[S2]).toMatchObject({ label: '設問2', answerForm: 'text', charLimit: 30, choices: null, choose: null, prompt: '下線①の対策の目的を 30 字以内で述べよ。' })
    expect(byId[S3_1B]).toMatchObject({ label: 'b', answerForm: 'blank', charLimit: null, choose: null })
    expect(byId[S3_2], '選ぶ数の決まりの欄の無い選択の設問の葉が one でない').toMatchObject({ answerForm: 'choice', choices: { ア: '入力値の検査', イ: '通信の暗号化', ウ: '定期的なバックアップ', エ: '権限の分離' }, choose: 'one' })
    expect(byId[S3_3], '2 つ以上を選べる選択の設問の葉が many でない').toMatchObject({ answerForm: 'choice', choices: many.leaf!.choices, choose: 'many' })
  })

  // @covers REQ-725#case-without-answers
  it('事例の応答は、解答例・別解・午後の解説・採点の観点・出題趣旨・採点講評のどれも含まない', async () => {
    const w = await pmWorld()
    const c = await openCase(w)
    const keys = keysDeep(c)
    for (const k of ANSWER_FIELDS) expect(keys.has(k), `事例の応答に ${k} がある`).toBe(false)
    const strings = stringsDeep(c).join('\n')
    for (const secret of SECRET_TEXTS(CASE)) expect(strings, `事例の応答に答えを出す前に渡さない文がある: ${secret}`).not.toContain(secret)
  })

  // @covers REQ-726#unknown-case-not-found
  it('投入されていない事例を開くと、見つからないこととして断られる', async () => {
    const w = await pmWorld()
    const r = await w.call('GET', '/api/pm/cases/2025r07a-pm09')
    expect(r.status).toBe(404)
    expect(r.code).toBe('NOT_FOUND')
  })

  // @covers REQ-726#removed-case-not-found
  it('今の投入から無くなり印の立った事例を開くと、無い事例と同じく見つからないこととして断られ、答え始めても取り組みが作られない', async () => {
    const w = await pmWorld()
    await ok(w, 'GET', `/api/pm/cases/${MODIFIED_CASE.id}`)
    retireCase(w.db, MODIFIED_CASE.id)
    const opened = await w.call('GET', `/api/pm/cases/${MODIFIED_CASE.id}`)
    expect(opened.status, '印の立った事例が開けた').toBe(404)
    expect(opened.code).toBe('NOT_FOUND')
    const started = await w.call('POST', `/api/pm/cases/${MODIFIED_CASE.id}/attempts`, {})
    expect(started.status, '印の立った事例で答え始められた').toBe(404)
    expect(started.code).toBe('NOT_FOUND')
    expect(w.db.prepare('SELECT COUNT(*) AS n FROM pm_attempts').get(), '印の立った事例の取り組みが作られた').toEqual({ n: 0 })
  })

  // @covers REQ-743#frequency-excludes-pm-links
  it('午後の設問が論点に結び付いても、その論点の出題頻度と出題回数の印は結び付きの無いときと同じ', async () => {
    const without = await topicViews(false)
    const withLink = await topicViews(true)
    expect(without.detail.topic.questionCount, '前提の論点の出題頻度が午前の過去問の数でない').toBe(3)
    expect(withLink.detail.topic, '論点の画面の出題頻度か出題回数の印が午後の結び付きで変わった').toEqual(without.detail.topic)
    expect(withLink.detail.questions).toEqual(without.detail.questions)
    expect(withLink.list, '論点の一覧が午後の結び付きで変わった').toEqual(without.list)
    expect(withLink.me?.nextTopics, '次に学ぶの並びが午後の結び付きで変わった').toEqual(without.me?.nextTopics)
  })
})
