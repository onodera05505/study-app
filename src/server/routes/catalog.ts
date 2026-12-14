import { examOf } from '../../shared/exam'
import { and, eq, sql } from 'drizzle-orm'
import { Hono } from 'hono'
import { z } from 'zod'
import type { Bindings, Db, Variables } from '../lib/db'
import { getDb, schema } from '../lib/db'
import { explanationOf, type ExplanationColumns } from '../lib/explanations'
import { frequencyTierOf } from '../lib/frequency-tier'
import { listOrder, listOrderJoin, nextTopics, recommendedOrder } from '../lib/next-topics'
import { joinStatus, stageOf, statusOf, statusSourceOf } from '../lib/understanding'
import { bodyErrorMessage } from '../lib/body-error'
import { ErrorCode, refuse } from '../lib/refusal'
import { compareExam, dedupe } from '../lib/session-builder'

export const catalogRoutes = new Hono<{ Bindings: Bindings; Variables: Variables }>()

catalogRoutes.get('/fields', async (c) => {
  const db = getDb(c.env)
  const userId = c.get('user').id
  const roadmap = examOf(c.env.EXAM).roadmap
  const stage = stageOf(roadmap)
  const rows = await db.all<{
    field: string
    topics: number
    questions: number
    understood: number
    partly: number
    untouched: number
    unanswered: number
  }>(sql`
    SELECT s.field                                       AS field,
           COUNT(*)                                      AS topics,
           COALESCE(SUM(t.question_count), 0)            AS questions,
           SUM(CASE WHEN ${stage} = 3 THEN 1 ELSE 0 END) AS understood,
           SUM(CASE WHEN ${stage} = 2 THEN 1 ELSE 0 END) AS partly,
           SUM(CASE WHEN ${stage} = 1 THEN 1 ELSE 0 END) AS untouched,
           SUM(CASE WHEN ${stage} = 0 THEN 1 ELSE 0 END) AS unanswered
      FROM topics t
      JOIN syllabus_items s ON s.id = t.syllabus_item_id
      ${joinStatus(userId, roadmap)}
     GROUP BY s.field
  `)
  const order = examOf(c.env.EXAM).fields
  rows.sort((a, b) => order.indexOf(a.field) - order.indexOf(b.field))
  return c.json({
    fields: rows.map((r) => ({
      field: r.field,
      topics: r.topics,
      questions: r.questions,
      understood: r.understood,
      partly: r.partly,
      untouched: r.untouched,
      unanswered: r.unanswered,
    })),
  })
})

catalogRoutes.get('/categories', async (c) => {
  const db = getDb(c.env)
  const userId = c.get('user').id
  const roadmap = examOf(c.env.EXAM).roadmap
  const field = c.req.query('field')
  const rows = await db.all<{
    middleNo: number
    middle: string
    major: string
    field: string
    topics: number
    questions: number
    understood: number
  }>(sql`
    SELECT s.middle_no                                    AS middleNo,
           s.middle                                       AS middle,
           s.major                                        AS major,
           s.field                                        AS field,
           COUNT(*)                                       AS topics,
           COALESCE(SUM(t.question_count), 0)             AS questions,
           SUM(CASE WHEN ${stageOf(roadmap)} = 3 THEN 1 ELSE 0 END) AS understood
      FROM topics t
      JOIN syllabus_items s ON s.id = t.syllabus_item_id
      ${joinStatus(userId, roadmap)}
     ${field ? sql`WHERE s.field = ${field}` : sql``}
     GROUP BY s.middle_no, s.middle, s.major, s.field
     ORDER BY s.middle_no
  `)
  return c.json({
    categories: rows.map((r) => ({
      middleNo: r.middleNo,
      middle: r.middle,
      major: r.major,
      field: r.field,
      topics: r.topics,
      questions: r.questions,
      understood: r.understood,
    })),
  })
})

const topicQuery = z.object({
  field: z.string().optional(),
  middleNo: z.coerce.number().int().optional(),
  status: z.string().optional(),
  sort: z.enum(['structure', 'recommended']).default('structure'),
  limit: z.coerce.number().int().min(1).max(500).default(200),
})

type UnitStructure = { overview: string; groups: { no: number; name: string; description: string }[] }

async function unitStructureOf(db: Db, middleNo: number): Promise<UnitStructure | null> {
  const [plan, groups] = await Promise.all([
    db.get<{ overview: string }>(sql`SELECT overview FROM unit_plans WHERE middle_no = ${middleNo}`),
    db.all<{ no: number; name: string; description: string }>(sql`
      SELECT group_no AS no, name, description FROM unit_groups WHERE middle_no = ${middleNo} ORDER BY group_no
    `),
  ])
  if (!plan || groups.length === 0) return null
  return {
    overview: plan.overview,
    groups: groups.map((g) => ({ no: g.no, name: g.name, description: g.description })),
  }
}

catalogRoutes.get('/topics', async (c) => {
  const parsed = topicQuery.safeParse(c.req.query())
  if (!parsed.success) return refuse(c, ErrorCode.INVALID_INPUT, { error: '検索条件が正しくありません', status: 400 })
  const { field, middleNo, status, sort, limit } = parsed.data

  const db = getDb(c.env)
  const userId = c.get('user').id
  const roadmap = examOf(c.env.EXAM).roadmap

  const lowest = roadmap ? 1 : 0
  const wanted = [
    ...new Set(
      (status ?? '')
        .split(',')
        .filter((x) => x.trim() !== '')
        .map((x) => Number(x))
        .filter((n) => Number.isInteger(n) && n >= lowest && n <= 3),
    ),
  ]
  const conditions = [
    field ? sql`AND s.field = ${field}` : sql``,
    middleNo !== undefined ? sql`AND s.middle_no = ${middleNo}` : sql``,
    wanted.length > 0
      ? sql`AND ${stageOf(roadmap)} IN (${sql.join(wanted.map((n) => sql`${n}`), sql`, `)})`
      : sql``,
  ]
  const ordering = sort === 'recommended' ? recommendedOrder(roadmap) : sql`ORDER BY ${listOrder(roadmap)}`

  const structureP =
    !roadmap && middleNo !== undefined && sort === 'structure'
      ? unitStructureOf(db, middleNo)
      : Promise.resolve(null)

  const rowsP = db.all<{
    id: number
    term: string
    subtitle: string | null
    questionCount: number
    status: number | null
    statusSource: 'auto' | 'override' | null
    field: string
    middle: string
    itemNo: number | null
    itemName: string
    groupNo: number | null
    isNew: number
    sortOrder: number | null
    round: string | null
    roundLabel: string | null
    tier: number | null
  }>(sql`
    SELECT t.id            AS id,
           t.term          AS term,
           ${roadmap ? sql`t.subtitle` : sql`NULL`} AS subtitle,
           t.question_count AS questionCount,
           ${statusOf(roadmap)} AS status,
           ${statusSourceOf(roadmap)} AS statusSource,
           s.field         AS field,
           s.middle        AS middle,
           ${roadmap ? sql`NULL` : sql`s.id`} AS itemNo,
           s.name          AS itemName,
           ${roadmap ? sql`NULL` : sql`ug.group_no`} AS groupNo,
           t.is_new        AS isNew,
           ${roadmap ? sql`t.sort_order` : sql`NULL`} AS sortOrder,
           ${roadmap ? sql`t.round` : sql`NULL`} AS round,
           ${roadmap ? sql`t.round_label` : sql`NULL`} AS roundLabel,
           ${roadmap ? sql`t.tier` : sql`NULL`} AS tier
      FROM topics t
      JOIN syllabus_items s ON s.id = t.syllabus_item_id
      ${joinStatus(userId, roadmap)}
      ${listOrderJoin(roadmap)}
     WHERE 1 = 1 ${conditions[0]} ${conditions[1]} ${conditions[2]}
     ${ordering}
     LIMIT ${limit}
  `)
  const [structure, rows] = await Promise.all([structureP, rowsP])
  return c.json({
    structure,
    topics: rows.map((r) => ({
      id: r.id,
      term: r.term,
      subtitle: r.subtitle,
      questionCount: r.questionCount,
      status: r.status,
      statusSource: r.statusSource,
      field: r.field,
      middle: r.middle,
      itemNo: r.itemNo,
      itemName: r.itemName,
      groupNo: structure ? r.groupNo : null,
      isNew: r.isNew,
      sortOrder: r.sortOrder,
      round: r.round,
      roundLabel: r.roundLabel,
      tier: r.tier,
      frequencyTier: frequencyTierOf(r.questionCount, roadmap),
    })),
  })
})

type TopicLinkRow = { id: number; term: string; questionCount: number }

catalogRoutes.get('/topics/:id', async (c) => {
  const id = Number(c.req.param('id'))
  if (!Number.isInteger(id)) return refuse(c, ErrorCode.INVALID_INPUT, { error: '不正な ID です', status: 400 })

  const db = getDb(c.env)
  const userId = c.get('user').id
  const roadmap = examOf(c.env.EXAM).roadmap

  const topicP = db.get<{
    id: number
    term: string
    subtitle: string | null
    explanation: string | null
    detail: string | null
    questionCount: number
    isNew: number
    status: number | null
    statusSource: 'auto' | 'override' | null
    field: string
    major: string
    middle: string
    middleNo: number
    itemName: string
    tier: number | null
  }>(sql`
    SELECT t.id AS id, t.term AS term, ${roadmap ? sql`t.subtitle` : sql`NULL`} AS subtitle,
           t.explanation AS explanation, t.detail AS detail,
           t.question_count AS questionCount, t.is_new AS isNew,
           ${statusOf(roadmap)} AS status, ${statusSourceOf(roadmap)} AS statusSource,
           ${roadmap ? sql`t.tier` : sql`NULL`} AS tier,
           s.field AS field, s.major AS major, s.middle AS middle, s.name AS itemName,
           s.middle_no AS middleNo
      FROM topics t
      JOIN syllabus_items s ON s.id = t.syllabus_item_id
      ${joinStatus(userId, roadmap)}
     WHERE t.id = ${id}
  `)
  const questionsP = db.all<{
    id: string
    number: number
    examLabel: string
    text: string
    choices: string
    answer: string
    hasFigure: number
    figureDescription: string | null
    figureImage: string | null
    citation: string
    modified: number
    contentKey: string | null
    exam: string
  } & ExplanationColumns>(sql`
    SELECT q.id AS id, q.number AS number, q.exam_label AS examLabel, q.text AS text,
           q.choices AS choices, q.answer AS answer, q.has_figure AS hasFigure,
           q.figure_description AS figureDescription, q.figure_image AS figureImage,
           q.citation AS citation, q.modified AS modified,
           q.content_key AS contentKey, q.exam AS exam,
           qe.correct_reason AS explCorrectReason, qe.choices_json AS explChoicesJson
      FROM topic_questions tq
      JOIN past_questions q ON q.id = tq.question_id
      -- 問題ごとの解説は content_key（主キー）で結ぶので行は増えない
      LEFT JOIN question_explanations qe ON qe.content_key = q.content_key
     WHERE tq.topic_id = ${id}
     ORDER BY q.exam DESC, q.number
  `)

  const siblingsP: Promise<TopicLinkRow[]> = roadmap
    ? db.all<TopicLinkRow>(sql`
        SELECT id, term, question_count AS questionCount
          FROM topics
         WHERE syllabus_item_id = (SELECT syllabus_item_id FROM topics WHERE id = ${id})
           AND id <> ${id}
         ORDER BY question_count DESC
         LIMIT 8
      `)
    : db.all<TopicLinkRow>(sql`
        WITH me AS (
          SELECT t0.syllabus_item_id AS item, u0.middle_no AS mno, u0.group_no AS gno
            FROM topics t0 LEFT JOIN unit_group_topics u0 ON u0.topic_id = t0.id
           WHERE t0.id = ${id}
        )
        SELECT t.id AS id, t.term AS term, t.question_count AS questionCount
          FROM topics t
          JOIN syllabus_items s ON s.id = t.syllabus_item_id
          ${listOrderJoin(false)}
          JOIN me
         WHERE t.id <> ${id}
           AND CASE WHEN me.gno IS NULL THEN t.syllabus_item_id = me.item
                    ELSE ug.middle_no = me.mno AND ug.group_no = me.gno END
         ORDER BY ${listOrder(false)}
      `)

  const prerequisitesP: Promise<TopicLinkRow[]> = roadmap
    ? Promise.resolve([])
    : db.all<TopicLinkRow>(sql`
        SELECT t.id AS id, t.term AS term, t.question_count AS questionCount
          FROM topic_prerequisites tp
          JOIN topics t ON t.id = tp.prerequisite_topic_id
         WHERE tp.topic_id = ${id}
         ORDER BY tp.position
      `)

  const nextP = nextTopics(db, userId, { roadmap, limit: 1, exclude: id }).then((rows) => rows[0])

  const neighborsP: Promise<{ prev: { id: number; term: string } | null; next: { id: number; term: string } | null } | null> = roadmap
    ? Promise.all([
        db.get<{ id: number; term: string }>(sql`
          SELECT id, term FROM topics
           WHERE sort_order IS NOT NULL AND sort_order < (SELECT sort_order FROM topics WHERE id = ${id})
           ORDER BY sort_order DESC LIMIT 1`),
        db.get<{ id: number; term: string }>(sql`
          SELECT id, term FROM topics
           WHERE sort_order IS NOT NULL AND sort_order > (SELECT sort_order FROM topics WHERE id = ${id})
           ORDER BY sort_order ASC LIMIT 1`),
      ]).then(([prev, next]) => ({
        prev: prev ? { id: prev.id, term: prev.term } : null,
        next: next ? { id: next.id, term: next.term } : null,
      }))
    : Promise.resolve(null)

  const [topic, questions, siblings, prerequisites, next, neighbors] = await Promise.all([
    topicP,
    questionsP,
    siblingsP,
    prerequisitesP,
    nextP,
    neighborsP,
  ])
  if (!topic) return refuse(c, ErrorCode.NOT_FOUND, { error: '論点が見つかりません', status: 404 })

  const link = (r: TopicLinkRow) => ({
    id: r.id,
    term: r.term,
    questionCount: r.questionCount,
    frequencyTier: frequencyTierOf(r.questionCount, roadmap),
  })

  const deduped = dedupe(questions).sort(
    (x, y) => compareExam(y.exam, x.exam) || x.number - y.number,
  )

  return c.json({
    topic: {
      id: topic.id,
      term: topic.term,
      subtitle: topic.subtitle,
      explanation: topic.explanation,
      detail: topic.detail,
      questionCount: topic.questionCount,
      frequencyTier: frequencyTierOf(topic.questionCount, roadmap),
      isNew: topic.isNew,
      status: topic.status,
      statusSource: topic.statusSource,
      field: topic.field,
      major: topic.major,
      middle: topic.middle,
      middleNo: topic.middleNo,
      itemName: topic.itemName,
      tier: topic.tier,
    },
    questions: deduped.map((q) => ({
      id: q.id,
      number: q.number,
      examLabel: q.examLabel,
      text: q.text,
      choices: JSON.parse(q.choices),
      answer: q.answer,
      hasFigure: q.hasFigure,
      figureDescription: q.figureDescription,
      figureImage: q.figureImage,
      citation: q.citation,
      modified: q.modified,
      timesAsked: q.timesAsked,
      otherCitations: q.otherCitations,
      explanation: explanationOf(q),
    })),
    prerequisites: prerequisites.map(link),
    siblings: siblings.map(link),
    nextTopic: next ? link(next) : null,
    neighbors,
  })
})

const progressBody = z.object({ status: z.number().int().min(1).max(3) })

catalogRoutes.put('/topics/:id/progress', async (c) => {
  const id = Number(c.req.param('id'))
  const raw = await c.req.json().catch(() => null)
  const parsed = progressBody.safeParse(raw)
  if (!Number.isInteger(id)) return refuse(c, ErrorCode.INVALID_INPUT, { error: '論点の番号が正しくありません', status: 400 })
  if (!parsed.success) return refuse(c, ErrorCode.INVALID_INPUT, { error: bodyErrorMessage(parsed.error, raw, { status: '理解度' }), status: 400 })
  const db = getDb(c.env)
  const userId = c.get('user').id
  const exists = await db.get<{ id: number }>(sql`SELECT id FROM topics WHERE id = ${id}`)
  if (!exists) return refuse(c, ErrorCode.NOT_FOUND, { error: '論点が見つかりません', status: 404 })
  await db
    .insert(schema.progress)
    .values({ userId, topicId: id, status: parsed.data.status })
    .onConflictDoUpdate({
      target: [schema.progress.userId, schema.progress.topicId],
      set: { status: parsed.data.status, updatedAt: sql`(unixepoch())` },
    })
  return c.json({ ok: true, status: parsed.data.status })
})

catalogRoutes.get('/glossary', async (c) => {
  const db = getDb(c.env)
  const rows = await db.all<{ term: string; brief: string; topicId: number | null }>(sql`
    SELECT term, brief, topic_id AS topicId FROM glossary ORDER BY term
  `)
  c.header('Cache-Control', 'private, max-age=3600')
  return c.json({ glossary: rows.map((r) => ({ term: r.term, brief: r.brief, topicId: r.topicId })) })
})

catalogRoutes.get('/exams', async (c) => {
  const db = getDb(c.env)
  const userId = c.get('user').id
  const rows = await db.all<{
    exam: string
    examLabel: string
    questions: number
    attempts: number
    bestScore: number | null
  }>(sql`
    SELECT q.exam            AS exam,
           q.exam_label      AS examLabel,
           COUNT(*)          AS questions,
           (SELECT COUNT(*) FROM sessions se
             WHERE se.user_id = ${userId} AND se.source_exam = q.exam AND se.status = 'completed')
                             AS attempts,
           (SELECT MAX(se.correct_count) FROM sessions se
             WHERE se.user_id = ${userId} AND se.source_exam = q.exam AND se.status = 'completed')
                             AS bestScore
      FROM past_questions q
     GROUP BY q.exam, q.exam_label
     ORDER BY q.exam ASC
  `)
  if (!examOf(c.env.EXAM).roadmap) rows.sort((x, y) => compareExam(y.exam, x.exam))
  return c.json({
    exams: rows.map((r) => ({
      exam: r.exam,
      examLabel: r.examLabel,
      questions: r.questions,
      attempts: r.attempts,
      bestScore: r.bestScore,
    })),
  })
})
