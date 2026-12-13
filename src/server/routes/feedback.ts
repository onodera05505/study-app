import { sql } from 'drizzle-orm'
import { Hono } from 'hono'
import { z } from 'zod'
import type { Bindings, Variables } from '../lib/db'
import { getDb } from '../lib/db'
import { bodyErrorMessage } from '../lib/body-error'
import { ErrorCode, refuse } from '../lib/refusal'

export const feedbackRoutes = new Hono<{ Bindings: Bindings; Variables: Variables }>()

const body = z.object({
  body: z.string().trim().min(1, '本文を入れてください').max(2000, '2,000 字以内にしてください'),
  kind: z.enum(['text', 'unclear', 'good', 'improve', 'other']),
  page: z.string().max(200).optional(),
  topicId: z.number().int().positive().optional(),
  questionId: z.string().max(64).optional(),
})

const DAILY_LIMIT = 20

feedbackRoutes.post('/', async (c) => {
  const raw = await c.req.json().catch(() => null)
  const parsed = body.safeParse(raw)
  if (!parsed.success) {
    const issue = parsed.error.issues[0]
    const onBody = issue?.path?.[0] === 'body' && issue.code !== 'invalid_type'
    const reason = onBody
      ? issue.message
      : bodyErrorMessage(parsed.error, raw, { body: '本文', kind: '種類', page: 'ページ', topicId: '論点', questionId: '問題' })
    return refuse(c, ErrorCode.INVALID_INPUT, { error: reason, status: 400 })
  }
  const db = getDb(c.env)
  const userId = c.get('user').id
  const since = Math.floor(Date.now() / 1000) - 24 * 60 * 60
  const recent = await db.get<{ n: number }>(sql`
    SELECT COUNT(*) AS n FROM feedback WHERE user_id = ${userId} AND created_at >= ${since}
  `)
  if ((recent?.n ?? 0) >= DAILY_LIMIT) {
    return refuse(c, ErrorCode.RATE_LIMITED, { error: '本日の送信は上限に達しました。明日またお願いします', status: 429 })
  }
  const id = crypto.randomUUID()
  const v = parsed.data
  await db.run(sql`
    INSERT INTO feedback (id, user_id, kind, page, topic_id, question_id, body)
    VALUES (${id}, ${userId}, ${v.kind}, ${v.page ?? null}, ${v.topicId ?? null}, ${v.questionId ?? null}, ${v.body})
  `)
  return c.json({ id }, 201)
})
