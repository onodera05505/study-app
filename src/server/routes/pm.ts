import { sql } from 'drizzle-orm'
import { Hono } from 'hono'
import type { Context } from 'hono'
import { z } from 'zod'
import { examOf, type PmSection } from '../../shared/exam'
import type { Bindings, Db, Variables } from '../lib/db'
import { getDb } from '../lib/db'
import { bodyErrorMessage } from '../lib/body-error'
import { ErrorCode, refuse } from '../lib/refusal'
import { compareExam } from '../lib/session-builder'
import {
  PM_ANSWER_MAX_LENGTH,
  PM_CASE_ID,
  PM_ITEM_ID,
  PM_POINT_ID,
  answerSnapshots,
  attemptBody,
  caseItems,
  leafIdsOf,
  openAttempt,
  ownAttempt,
} from '../lib/pm'

type Env = { Bindings: Bindings; Variables: Variables }

export const pmRoutes = new Hono<Env>()

const epochNow = () => Math.floor(Date.now() / 1000)

const sectionOf = (c: Context<Env>): PmSection => examOf(c.env.EXAM).pm as PmSection

const answersBody = z.object({
  answers: z.array(
    z
      .object({
        itemId: z.string().regex(PM_ITEM_ID),
        text: z.string().refine((t) => [...t].length <= PM_ANSWER_MAX_LENGTH),
      })
      .strict(),
  ),
})

const scoresBody = z.object({
  scores: z
    .array(
      z
        .object({
          itemId: z.string().regex(PM_ITEM_ID),
          selfScore: z.number().int().min(0).max(2),
          pointsChecked: z.array(z.string().regex(PM_POINT_ID)),
        })
        .strict(),
    )
    .min(1),
})

const ANSWERS_LABELS = { answers: '午後の答え' }
const SCORES_LABELS = { scores: '自己採点' }

const CASE_NOT_FOUND = { error: '事例が見つかりません', status: 404 } as const
const ATTEMPT_NOT_FOUND = { error: '取り組みが見つかりません', status: 404 } as const
const ALREADY_REVEALED = { error: 'この取り組みはもう答えを出しています', status: 409 } as const
const NOT_A_LEAF = { error: 'この事例の設問の葉でない設問への答えが含まれています', status: 400 } as const

async function caseExists(db: Db, id: string): Promise<boolean> {
  const row = await db.get<{ id: string }>(sql`SELECT id FROM pm_cases WHERE id = ${id}`)
  return row !== undefined
}

async function currentCaseExists(db: Db, id: string): Promise<boolean> {
  const row = await db.get<{ id: string }>(sql`SELECT id FROM pm_cases WHERE id = ${id} AND retired = 0`)
  return row !== undefined
}

pmRoutes.get('/fields', async (c) => {
  const db = getDb(c.env)
  const userId = c.get('user').id
  const [counts, progress] = await Promise.all([
    db.all<{ field: string; n: number }>(sql`SELECT field, COUNT(*) AS n FROM pm_cases WHERE retired = 0 GROUP BY field`),
    db.all<{ field: string; scoredCases: number; leaves: number; good: number }>(sql`
      WITH latest AS (
        SELECT a.id AS id, a.case_id AS caseId,
               ROW_NUMBER() OVER (PARTITION BY a.case_id ORDER BY a.started_at DESC, a.id DESC) AS rn
          FROM pm_attempts a
         WHERE a.user_id = ${userId} AND a.status = 'scored'
      )
      SELECT c.field AS field,
             COUNT(DISTINCT l.caseId) AS scoredCases,
             COUNT(x.item_id) AS leaves,
             COALESCE(SUM(CASE WHEN x.self_score = 2 THEN 1 ELSE 0 END), 0) AS good
        FROM latest l
        JOIN pm_cases c ON c.id = l.caseId
        LEFT JOIN pm_attempt_answers x ON x.attempt_id = l.id
       WHERE l.rn = 1
       GROUP BY c.field
    `),
  ])
  const caseCount = new Map(counts.map((r) => [r.field, r.n]))
  const byField = new Map(progress.map((r) => [r.field, r]))
  return c.json({
    fields: sectionOf(c).fields.map((f) => {
      const p = byField.get(f.code)
      return {
        code: f.code,
        name: f.name,
        required: f.required,
        caseCount: caseCount.get(f.code) ?? 0,
        scoredCaseCount: p?.scoredCases ?? 0,
        goodRate: p ? p.good / p.leaves : null,
      }
    }),
  })
})

pmRoutes.get('/fields/:code', async (c) => {
  const field = sectionOf(c).fields.find((f) => f.code === c.req.param('code'))
  if (!field) return refuse(c, ErrorCode.NOT_FOUND, { error: '午後の分野が見つかりません', status: 404 })
  const db = getDb(c.env)
  const userId = c.get('user').id
  const [guide, cases] = await Promise.all([
    db.get<{ overview: string; body: string }>(sql`SELECT overview, body FROM pm_guides WHERE field = ${field.code}`),
    db.all<{
      id: string
      exam: string
      examLabel: string
      number: number
      title: string
      citation: string
      modified: number
      scored: number
    }>(sql`
      SELECT c.id AS id, c.exam AS exam, c.exam_label AS examLabel, c.number AS number, c.title AS title,
             c.citation AS citation, c.modified AS modified,
             EXISTS (
               SELECT 1 FROM pm_attempts a WHERE a.case_id = c.id AND a.user_id = ${userId} AND a.status = 'scored'
             ) AS scored
        FROM pm_cases c
       WHERE c.field = ${field.code} AND c.retired = 0
    `),
  ])
  cases.sort((a, b) => compareExam(b.exam, a.exam) || a.number - b.number)
  return c.json({
    field: { code: field.code, name: field.name, required: field.required },
    guide: guide ? { overview: guide.overview, body: guide.body } : null,
    cases: cases.map((r) => ({
      id: r.id,
      exam: r.exam,
      examLabel: r.examLabel,
      number: r.number,
      title: r.title,
      citation: r.citation,
      modified: r.modified === 1,
      scored: r.scored === 1,
    })),
  })
})

pmRoutes.get('/cases/:id', async (c) => {
  const db = getDb(c.env)
  const userId = c.get('user').id
  const id = c.req.param('id')
  const row = await db.get<{
    id: string
    exam: string
    examLabel: string
    number: number
    field: string
    title: string
    citation: string
    modified: number
    body: string
  }>(sql`
    SELECT id, exam, exam_label AS examLabel, number, field, title, citation, modified, body
      FROM pm_cases WHERE id = ${id} AND retired = 0
  `)
  if (!row) return refuse(c, ErrorCode.NOT_FOUND, CASE_NOT_FOUND)
  const [figures, items, openId] = await Promise.all([
    db.all<{ id: string; label: string; image: string | null; tableMd: string | null; description: string }>(sql`
      SELECT id, label, image, table_md AS tableMd, description
        FROM pm_case_figures WHERE case_id = ${row.id} ORDER BY position
    `),
    caseItems(db, row.id, true),
    openAttempt(db, userId, row.id),
  ])
  return c.json({
    id: row.id,
    exam: row.exam,
    examLabel: row.examLabel,
    number: row.number,
    field: row.field,
    title: row.title,
    citation: row.citation,
    modified: row.modified === 1,
    body: row.body,
    figures: figures.map((f) => ({ id: f.id, label: f.label, image: f.image, tableMd: f.tableMd, description: f.description })),
    items: items.map((i) => ({
      id: i.id,
      parentId: i.parentId,
      level: i.level,
      label: i.label,
      prompt: i.prompt,
      answerForm: i.answerForm,
      charLimit: i.charLimit,
      choices: i.choicesJson === null ? null : (JSON.parse(i.choicesJson) as Record<string, string>),
      choose: i.answerForm === 'choice' ? i.choose : null,
    })),
    openAttemptId: openId?.id ?? null,
  })
})

pmRoutes.post('/cases/:id/attempts', async (c) => {
  const db = getDb(c.env)
  const userId = c.get('user').id
  const caseId = c.req.param('id')
  if (!(await currentCaseExists(db, caseId))) return refuse(c, ErrorCode.NOT_FOUND, CASE_NOT_FOUND)
  for (;;) {
    await db.run(sql`
      INSERT INTO pm_attempts (id, user_id, case_id, status, started_at)
      VALUES (${crypto.randomUUID()}, ${userId}, ${caseId}, 'answering', ${epochNow()})
      ON CONFLICT DO NOTHING
    `)
    const open = await openAttempt(db, userId, caseId)
    if (open) return c.json(await attemptBody(db, open))
  }
})

pmRoutes.get('/attempts', async (c) => {
  const db = getDb(c.env)
  const userId = c.get('user').id
  const caseId = c.req.query('caseId')
  if (caseId !== undefined) {
    if (!PM_CASE_ID.test(caseId)) return refuse(c, ErrorCode.INVALID_INPUT, { error: '事例の ID の形が正しくありません', status: 400 })
    if (!(await caseExists(db, caseId))) return refuse(c, ErrorCode.NOT_FOUND, CASE_NOT_FOUND)
  }
  const rows = await db.all<{
    id: string
    caseId: string
    caseTitle: string
    citation: string
    status: string
    startedAt: number
    revealedAt: number | null
    scoredAt: number | null
    good: number
    partial: number
    bad: number
  }>(sql`
    SELECT a.id AS id, a.case_id AS caseId, c.title AS caseTitle, c.citation AS citation, a.status AS status,
           a.started_at AS startedAt, a.revealed_at AS revealedAt, a.scored_at AS scoredAt,
           (SELECT COUNT(*) FROM pm_attempt_answers x WHERE x.attempt_id = a.id AND x.self_score = 2) AS good,
           (SELECT COUNT(*) FROM pm_attempt_answers x WHERE x.attempt_id = a.id AND x.self_score = 1) AS partial,
           (SELECT COUNT(*) FROM pm_attempt_answers x WHERE x.attempt_id = a.id AND x.self_score = 0) AS bad
      FROM pm_attempts a
      JOIN pm_cases c ON c.id = a.case_id
     WHERE a.user_id = ${userId} ${caseId === undefined ? sql`` : sql`AND a.case_id = ${caseId}`}
     ORDER BY a.started_at DESC, a.id DESC
     LIMIT 100
  `)
  return c.json({
    attempts: rows.map((r) => ({
      id: r.id,
      caseId: r.caseId,
      caseTitle: r.caseTitle,
      citation: r.citation,
      status: r.status,
      startedAt: r.startedAt,
      revealedAt: r.revealedAt,
      scoredAt: r.scoredAt,
      tally: r.status === 'scored' ? { good: r.good, partial: r.partial, bad: r.bad } : null,
    })),
  })
})

pmRoutes.get('/attempts/:id', async (c) => {
  const db = getDb(c.env)
  const attempt = await ownAttempt(db, c.get('user').id, c.req.param('id'))
  if (!attempt) return refuse(c, ErrorCode.NOT_FOUND, ATTEMPT_NOT_FOUND)
  return c.json(await attemptBody(db, attempt))
})

const ANSWERING = "EXISTS (SELECT 1 FROM pm_attempts WHERE id = ?1 AND status = 'answering')"

function upsertAnswers(d1: D1Database, attemptId: string, answers: { itemId: string; text: string }[]): D1PreparedStatement[] {
  const last = new Map(answers.map((a) => [a.itemId, a.text]))
  return [...last].map(([itemId, text]) =>
    d1
      .prepare(
        `INSERT INTO pm_attempt_answers (attempt_id, item_id, answer_text)
         SELECT ?1, ?2, ?3 WHERE ${ANSWERING}
         ON CONFLICT (attempt_id, item_id) DO UPDATE SET answer_text = excluded.answer_text`,
      )
      .bind(attemptId, itemId, text),
  )
}

async function answeringAttempt(c: Context<Env>, labels: Record<string, string>) {
  const raw = await c.req.json().catch(() => null)
  const parsed = answersBody.safeParse(raw)
  if (!parsed.success) return { refusal: refuse(c, ErrorCode.INVALID_INPUT, { error: bodyErrorMessage(parsed.error, raw, labels), status: 400 }) }
  const db = getDb(c.env)
  const attempt = await ownAttempt(db, c.get('user').id, c.req.param('id') as string)
  if (!attempt) return { refusal: refuse(c, ErrorCode.NOT_FOUND, ATTEMPT_NOT_FOUND) }
  if (attempt.status !== 'answering') return { refusal: refuse(c, ErrorCode.CONFLICT, ALREADY_REVEALED) }
  const leaves = new Set(leafIdsOf(await caseItems(db, attempt.caseId)))
  if (!parsed.data.answers.every((a) => leaves.has(a.itemId))) return { refusal: refuse(c, ErrorCode.INVALID_INPUT, NOT_A_LEAF) }
  return { db, attempt, answers: parsed.data.answers }
}

pmRoutes.put('/attempts/:id/answers', async (c) => {
  const got = await answeringAttempt(c, ANSWERS_LABELS)
  if ('refusal' in got) return got.refusal
  const { db, attempt, answers } = got
  const d1 = c.env.DB
  const [marked] = await d1.batch([
    d1.prepare("UPDATE pm_attempts SET saved_at = ?2 WHERE id = ?1 AND status = 'answering'").bind(attempt.id, epochNow()),
    ...upsertAnswers(d1, attempt.id, answers),
  ])
  if (marked.meta.changes === 0) return refuse(c, ErrorCode.CONFLICT, ALREADY_REVEALED)
  return c.json(await attemptBody(db, (await ownAttempt(db, c.get('user').id, attempt.id))!))
})

pmRoutes.post('/attempts/:id/reveal', async (c) => {
  const got = await answeringAttempt(c, ANSWERS_LABELS)
  if ('refusal' in got) return got.refusal
  const { db, attempt, answers } = got
  const d1 = c.env.DB
  const results = await d1.batch([
    d1
      .prepare(
        `INSERT INTO pm_attempt_answers (attempt_id, item_id, answer_text)
         SELECT ?1, i.id, ''
           FROM pm_items i
          WHERE i.case_id = ?2
            AND NOT EXISTS (SELECT 1 FROM pm_items ch WHERE ch.parent_id = i.id)
            AND ${ANSWERING}
         ON CONFLICT (attempt_id, item_id) DO NOTHING`,
      )
      .bind(attempt.id, attempt.caseId),
    ...upsertAnswers(d1, attempt.id, answers),
    d1
      .prepare(
        `UPDATE pm_attempt_answers
            SET answer_example = (SELECT i.answer_example FROM pm_items i WHERE i.id = pm_attempt_answers.item_id),
                answer_alts_json = COALESCE((SELECT i.answer_alts_json FROM pm_items i WHERE i.id = pm_attempt_answers.item_id), '[]'),
                answer_note = (SELECT i.answer_note FROM pm_items i WHERE i.id = pm_attempt_answers.item_id),
                points_json = COALESCE((SELECT e.points_json FROM pm_explanations e WHERE e.item_id = pm_attempt_answers.item_id), '[]')
          WHERE attempt_id = ?1 AND ${ANSWERING}`,
      )
      .bind(attempt.id),
    d1
      .prepare("UPDATE pm_attempts SET status = 'revealed', revealed_at = ?2, saved_at = ?2 WHERE id = ?1 AND status = 'answering'")
      .bind(attempt.id, epochNow()),
  ])
  if (results[results.length - 1].meta.changes === 0) return refuse(c, ErrorCode.CONFLICT, ALREADY_REVEALED)
  return c.json(await attemptBody(db, (await ownAttempt(db, c.get('user').id, attempt.id))!))
})

pmRoutes.put('/attempts/:id/scores', async (c) => {
  const raw = await c.req.json().catch(() => null)
  const parsed = scoresBody.safeParse(raw)
  if (!parsed.success) return refuse(c, ErrorCode.INVALID_INPUT, { error: bodyErrorMessage(parsed.error, raw, SCORES_LABELS), status: 400 })
  const db = getDb(c.env)
  const userId = c.get('user').id
  const attempt = await ownAttempt(db, userId, c.req.param('id'))
  if (!attempt) return refuse(c, ErrorCode.NOT_FOUND, ATTEMPT_NOT_FOUND)
  if (attempt.status === 'answering') return refuse(c, ErrorCode.CONFLICT, { error: 'この取り組みはまだ答えを出していません', status: 409 })
  const snapshots = new Map((await answerSnapshots(db, attempt)).map((s) => [s.itemId, new Set(s.points.map((p) => p.id))]))
  const scores = parsed.data.scores
  const valid =
    new Set(scores.map((s) => s.itemId)).size === scores.length &&
    scores.length === snapshots.size &&
    scores.every((s) => {
      const points = snapshots.get(s.itemId)
      return points !== undefined && s.pointsChecked.every((p) => points.has(p))
    })
  if (!valid) return refuse(c, ErrorCode.INVALID_INPUT, { error: '設問の葉すべての自己採点と、その設問の葉の採点の観点だけを送ってください', status: 400 })
  const d1 = c.env.DB
  await d1.batch([
    d1.prepare("UPDATE pm_attempts SET status = 'scored', scored_at = ?2 WHERE id = ?1").bind(attempt.id, epochNow()),
    ...scores.map((s) =>
      d1
        .prepare('UPDATE pm_attempt_answers SET self_score = ?1, points_checked_json = ?2 WHERE attempt_id = ?3 AND item_id = ?4')
        .bind(s.selfScore, JSON.stringify(s.pointsChecked), attempt.id, s.itemId),
    ),
  ])
  return c.json(await attemptBody(db, (await ownAttempt(db, userId, attempt.id))!))
})
