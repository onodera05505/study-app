import { examOf, resolveExam } from '../shared/exam'
import { Hono } from 'hono'
import type { Context } from 'hono'
import { matchedRoutes } from 'hono/route'
import { secureHeaders } from 'hono/secure-headers'
import { sql } from 'drizzle-orm'
import { NOT_CONFIGURED, readToken } from './lib/auth'
import type { Bindings, Variables } from './lib/db'
import { getDb } from './lib/db'
import { getSecret } from './lib/secret'
import { ErrorCode, refuse } from './lib/refusal'
import { nextTopics } from './lib/next-topics'
import { joinStatus, stageOf } from './lib/understanding'
import { authRoutes } from './routes/auth'
import { catalogRoutes } from './routes/catalog'
import { sessionRoutes } from './routes/sessions'
import { feedbackRoutes } from './routes/feedback'
import { pmRoutes } from './routes/pm'

const app = new Hono<{ Bindings: Bindings; Variables: Variables }>()

app.use(
  '*',
  secureHeaders({
    contentSecurityPolicy: {
      defaultSrc: ["'self'"],
      scriptSrc: ["'self'"],
      styleSrc: ["'self'", "'unsafe-inline'"],
      imgSrc: ["'self'", 'data:'],
      connectSrc: ["'self'"],
      frameAncestors: ["'none'"],
      objectSrc: ["'none'"],
      baseUri: ["'self'"],
    },
    strictTransportSecurity: 'max-age=31536000; includeSubDomains',
    xFrameOptions: 'DENY',
    xContentTypeOptions: 'nosniff',
    referrerPolicy: 'strict-origin-when-cross-origin',
  }),
)

const NOT_SERVED = { error: '見つかりません', status: 404 } as const

const api = new Hono<{ Bindings: Bindings; Variables: Variables }>()

api.use('*', async (c, next) => {
  if (!hasRouteHandler(c)) return next()
  if (!resolveExam(c.env.EXAM)) return refuse(c, ErrorCode.NOT_CONFIGURED, NOT_CONFIGURED)
  return next()
})

api.get('/health', (c) => c.json({ ok: true }))

api.route('/auth', authRoutes)

function hasRouteHandler(c: Context<{ Bindings: Bindings; Variables: Variables }>): boolean {
  return matchedRoutes(c).some((route) => {
    let handler = route.handler as ((...args: unknown[]) => unknown) & {
      __COMPOSED_HANDLER?: (...args: unknown[]) => unknown
    }
    while (handler.__COMPOSED_HANDLER) handler = handler.__COMPOSED_HANDLER as typeof handler
    return handler.length <= 1
  })
}

api.use('/pm/*', async (c, next) => {
  if (!examOf(c.env.EXAM).pm) return refuse(c, ErrorCode.NOT_FOUND, NOT_SERVED)
  return next()
})

api.use('*', async (c, next) => {
  if (!hasRouteHandler(c)) return next()
  if (c.req.path.startsWith('/api/auth/') || c.req.path === '/api/health') return next()
  const secret = getSecret(c.env)
  if (!secret) return refuse(c, ErrorCode.NOT_CONFIGURED, NOT_CONFIGURED)
  const header = c.req.header('Authorization') ?? ''
  const token = header.startsWith('Bearer ') ? header.slice(7) : ''
  const payload = token ? await readToken(secret, token) : null
  if (!payload) return refuse(c, ErrorCode.UNAUTHENTICATED, { error: 'ログインが必要です', status: 401 })
  c.set('user', { id: payload.sub, name: payload.name, role: payload.role })

  const db = getDb(c.env)
  await db.run(sql`
    INSERT INTO daily_visits (user_id, day) VALUES (${payload.sub}, ${jstDay(new Date())})
    ON CONFLICT(user_id, day) DO NOTHING
  `)

  await next()
})

api.get('/me', async (c) => {
  const db = getDb(c.env)
  const userId = c.get('user').id
  const roadmap = examOf(c.env.EXAM).roadmap

  const stage = stageOf(roadmap)
  const topics = await db.get<{ total: number; understood: number; partly: number }>(sql`
    SELECT COUNT(*) AS total,
           COALESCE(SUM(CASE WHEN ${stage} = 3 THEN 1 ELSE 0 END), 0) AS understood,
           COALESCE(SUM(CASE WHEN ${stage} = 2 THEN 1 ELSE 0 END), 0) AS partly
      FROM topics t
      ${joinStatus(userId, roadmap)}
  `)
  const recent = await db.all<{
    id: string
    kind: string
    scopeLabel: string
    questionCount: number
    correctCount: number | null
    finishedAt: number | null
  }>(sql`
    SELECT id, kind, scope_label AS scopeLabel, question_count AS questionCount,
           correct_count AS correctCount, finished_at AS finishedAt
      FROM sessions
     WHERE user_id = ${userId} AND status = 'completed'
     ORDER BY finished_at DESC LIMIT 5
  `)
  const next = await nextTopics(db, userId, { roadmap, limit: 10 })
  const today = jstDay(new Date())
  const visitRows = await db.all<{ day: string }>(sql`
    SELECT day FROM daily_visits WHERE user_id = ${userId} ORDER BY day DESC LIMIT 400
  `)
  const days = visitRows.map((r) => r.day)

  return c.json({
    user: { id: c.get('user').id, name: c.get('user').name, role: c.get('user').role },
    topics: {
      total: topics?.total ?? 0,
      understood: topics?.understood ?? 0,
      partly: topics?.partly ?? 0,
    },
    recentSessions: recent.map((r) => ({
      id: r.id,
      kind: r.kind,
      scopeLabel: r.scopeLabel,
      questionCount: r.questionCount,
      correctCount: r.correctCount,
      finishedAt: r.finishedAt,
    })),
    nextTopics: next.map((t) => ({ id: t.id, term: t.term, questionCount: t.questionCount, field: t.field })),
    visits: {
      today,
      streak: streakFrom(days, today),
      longest: longestStreak(days),
      total: days.length,
    },
  })
})

function jstDay(d: Date): string {
  return new Date(d.getTime() + 9 * 60 * 60 * 1000).toISOString().slice(0, 10)
}

function shiftDay(day: string, delta: number): string {
  const t = Date.parse(`${day}T00:00:00Z`) + delta * 86400000
  return new Date(t).toISOString().slice(0, 10)
}

function streakFrom(days: string[], today: string): number {
  const set = new Set(days)
  let n = 0
  let cursor = today
  while (set.has(cursor)) {
    n += 1
    cursor = shiftDay(cursor, -1)
  }
  return n
}

function longestStreak(days: string[]): number {
  const sorted = [...days].sort()
  let best = 0
  let run = 0
  let prev: string | null = null
  for (const d of sorted) {
    run = prev && shiftDay(prev, 1) === d ? run + 1 : 1
    best = Math.max(best, run)
    prev = d
  }
  return best
}

api.route('/', catalogRoutes)
api.route('/sessions', sessionRoutes)
api.route('/feedback', feedbackRoutes)
api.route('/pm', pmRoutes)

app.route('/api', api)

app.onError((err, c) => {
  console.error('unhandled error', err)
  return refuse(c, ErrorCode.INTERNAL, { error: 'サーバでエラーが発生しました', status: 500 })
})

app.notFound(async (c) => {
  if (c.req.path.startsWith('/api/')) return refuse(c, ErrorCode.NOT_FOUND, NOT_SERVED)
  const res = await c.env.ASSETS.fetch(c.req.raw)
  return new Response(res.body, res)
})

export default app
