import { and, eq, sql } from 'drizzle-orm'
import { Hono } from 'hono'
import { z } from 'zod'
import type { Bindings, Variables } from '../lib/db'
import { getDb, schema } from '../lib/db'
import { explanationOf, type ExplanationColumns } from '../lib/explanations'
import { buildQuestions, snapshotOf } from '../lib/session-builder'
import { bodyErrorMessage } from '../lib/body-error'
import { ErrorCode, refuse } from '../lib/refusal'
import { examOf } from '../../shared/exam'

export const sessionRoutes = new Hono<{ Bindings: Bindings; Variables: Variables }>()

// @implements BR-005
async function settings(db: ReturnType<typeof getDb>, env: Bindings) {
  const row = await db.query.appSettings.findFirst()
  // 既定値は試験ごとに違う（IT パスポート 100問120分 / 応用情報 午前 80問150分）。
  // app_settings に行があればそちらが優先。
  const e = examOf(env.EXAM)
  return (
    row ?? {
      id: 'default',
      drillSize: 10,
      mockSize: e.mockSize,
      mockTimeLimitSec: e.mockMinutes * 60,
      passOverallPct: 60,
      passFieldPct: 30,
      masteredStreak: 3,
      updatedAt: 0,
    }
  )
}

/** 種別と、それが必要とする範囲の対応。復習と模試は範囲を取らない
 *  （模試の回は任意。省略するとランダム構成になる）。 */
const SCOPE_FIELD = {
  drill: 'topicId',
  field: 'field',
  middle: 'middleNo',
} as const

const createBody = z
  .object({
    kind: z.enum(['drill', 'field', 'middle', 'review', 'mock']),
    // 範囲の値は契約の形（論点番号・単元番号は 1 以上、分野は空でない）で弾く。
    // ここを素通りさせると、形の誤りが「出題できる問題がありません」に化けて理由が伝わらない。
    topicId: z.number().int().min(1).optional(),
    field: z.string().min(1).optional(),
    middleNo: z.number().int().min(1).optional(),
    exam: z.string().min(1).optional(),
    size: z.number().int().min(1).max(100).optional(),
  })
  // 種別に対応する範囲の有無も入力の形。無いまま組み立てに渡すと種別ごとの分岐から
  // 外れ、頼んでいない範囲（弱点復習）のテストが黙って出来てしまう。
  .superRefine((body, ctx) => {
    const key = SCOPE_FIELD[body.kind as keyof typeof SCOPE_FIELD]
    if (key !== undefined && body[key] === undefined) ctx.addIssue({ code: 'custom', path: [key], message: '種別に対応する範囲がありません' })
  })

/** 本文の項目の、断りの理由で指す名前。 */
const CREATE_LABELS = { kind: '種別', topicId: '論点', field: '分野', middleNo: '単元', exam: '回', size: '問題数' }
const ANSWER_LABELS = { idx: '問題の番号', answer: '解答' }

// @implements REQ-050, REQ-051, REQ-055, REQ-057, REQ-105, REQ-109, REQ-243, REQ-247, BR-017, REQ-281, REQ-273, REQ-347
// @operation UC-004#startSession
sessionRoutes.post('/', async (c) => {
  const raw = await c.req.json().catch(() => null)
  const parsed = createBody.safeParse(raw)
  if (!parsed.success) return refuse(c, ErrorCode.INVALID_INPUT, { error: bodyErrorMessage(parsed.error, raw, CREATE_LABELS), status: 400 })
  const body = parsed.data

  const db = getDb(c.env)
  const userId = c.get('user').id

  // 進行中のテストは1つまで。放置されたものが新規開始を塞がないよう、
  // 断られた画面は進行中のテストを取り直して再開か破棄を選ばせる。
  const running = await db.query.sessions.findFirst({
    where: and(eq(schema.sessions.userId, userId), eq(schema.sessions.status, 'in_progress')),
  })
  if (running) {
    return refuse(c, ErrorCode.CONFLICT, { error: '進行中のテストがあります', status: 409 })
  }

  const cfg = await settings(db, c.env)
  const target = examOf(c.env.EXAM)
  const size =
    body.size ?? (body.kind === 'mock' ? cfg.mockSize : body.kind === 'drill' ? cfg.drillSize : target.practiceSize)

  const built = await buildQuestions(db, userId, {
    kind: body.kind,
    topicId: body.topicId,
    field: body.field,
    middleNo: body.middleNo,
    exam: body.exam,
    size,
    masteredStreak: cfg.masteredStreak,
    fieldRatio: target.fieldRatio,
    roadmap: target.roadmap ? { key: target.key, spec: target.roadmapSpec } : undefined,
  })
  if (built.questions.length === 0) {
    return refuse(c, ErrorCode.NOT_FOUND, { error: '出題できる問題がありません', status: 404 })
  }

  const sessionId = crypto.randomUUID()
  const timeLimit = body.kind === 'mock' ? cfg.mockTimeLimitSec : null

  const rows = built.questions.map((q, idx) => ({
    id: crypto.randomUUID(),
    sessionId,
    questionId: q.id,
    idx,
    snapshot: JSON.stringify(snapshotOf(q)),
  }))
  // テストの行と出題の行は 1 つの batch（D1 では 1 つのトランザクション）で保存し、
  // 途中の行で落ちたら何も残さない。残ると進行中のテストとして次の開始を塞ぐ。
  // D1 は 1 文あたりのバインド変数が 100 個まで。出題は 1 行 6 個なので 16 行ずつに割る。
  const CHUNK = 16
  const statements = [
    db.insert(schema.sessions).values({
      id: sessionId,
      userId,
      kind: body.kind,
      status: 'in_progress',
      sourceExam: built.sourceExam,
      scopeLabel: built.scopeLabel,
      timeLimitSec: timeLimit,
      questionCount: built.questions.length,
    }),
    ...Array.from({ length: Math.ceil(rows.length / CHUNK) }, (_, i) =>
      db.insert(schema.sessionQuestions).values(rows.slice(i * CHUNK, (i + 1) * CHUNK)),
    ),
  ] as const
  try {
    await db.batch(statements as unknown as Parameters<typeof db.batch>[0])
  } catch (err) {
    console.error('出題の保存に失敗', err)
    return refuse(c, ErrorCode.INTERNAL, { error: '出題を保存できなかったため、テストを始められませんでした', status: 500 })
  }

  return c.json(
    {
      id: sessionId,
      kind: body.kind,
      scopeLabel: built.scopeLabel,
      questionCount: built.questions.length,
      timeLimitSec: timeLimit,
    },
    201,
  )
})

/** 進行中のテスト。中断からの復帰に使う。 */
// @implements BR-015
// @operation UC-006#getCurrentSession
sessionRoutes.get('/current', async (c) => {
  const db = getDb(c.env)
  const userId = c.get('user').id
  const s = await db.query.sessions.findFirst({
    where: and(eq(schema.sessions.userId, userId), eq(schema.sessions.status, 'in_progress')),
  })
  if (!s) return c.json({ session: null })
  const answered = await db.get<{ n: number }>(
    sql`SELECT COUNT(*) AS n FROM session_questions WHERE session_id = ${s.id} AND result <> 0`,
  )
  return c.json({
    session: {
      id: s.id,
      userId: s.userId,
      kind: s.kind,
      status: s.status,
      sourceExam: s.sourceExam,
      scopeLabel: s.scopeLabel,
      timeLimitSec: s.timeLimitSec,
      questionCount: s.questionCount,
      correctCount: s.correctCount,
      startedAt: s.startedAt,
      finishedAt: s.finishedAt,
      answered: answered?.n ?? 0,
    },
  })
})

/** 進行中のテストを破棄する。 */
// @implements REQ-085, REQ-090
// @operation UC-006#discardCurrentSession
sessionRoutes.delete('/current', async (c) => {
  const db = getDb(c.env)
  const userId = c.get('user').id
  const s = await db.query.sessions.findFirst({
    where: and(eq(schema.sessions.userId, userId), eq(schema.sessions.status, 'in_progress')),
  })
  if (!s) return c.json({ ok: true })
  await db.delete(schema.sessions).where(eq(schema.sessions.id, s.id))
  return c.json({ ok: true })
})

// 他人のテストの ID は 404 になる（user_id で絞る）。
// @implements REQ-076, BR-018
async function loadSession(db: ReturnType<typeof getDb>, userId: string, id: string) {
  return db.query.sessions.findFirst({
    where: and(eq(schema.sessions.id, id), eq(schema.sessions.userId, userId)),
  })
}

/** 制限時間を過ぎているか。進行中のテストは「いま」で、締めたテストは締めた時刻で判じる
 *  （締めたテストも「いま」で見ると、制限時間内に締めたテストが期限の時刻を越えた途端に
 *  時間切れになってしまう）。残り時間が 0 に達した時点で時間切れ（ちょうどを含む）。 */
// @implements REQ-123
function isExpired(s: {
  status: string
  timeLimitSec: number | null
  startedAt: number
  finishedAt: number | null
}): boolean {
  if (!s.timeLimitSec) return false
  const deadline = s.startedAt + s.timeLimitSec
  if (s.status === 'in_progress') return Date.now() >= deadline * 1000
  return s.finishedAt !== null && s.finishedAt >= deadline
}

/** 現在の問題（未回答の最小 idx）。 */
// @implements REQ-058, REQ-060, REQ-071, REQ-111, REQ-116, REQ-117, REQ-237, REQ-238, REQ-240, REQ-344, REQ-346, BR-021, BR-034
// @operation UC-004#getCurrentQuestion
sessionRoutes.get('/:id/current', async (c) => {
  const db = getDb(c.env)
  const userId = c.get('user').id
  const s = await loadSession(db, userId, c.req.param('id'))
  if (!s) return refuse(c, ErrorCode.NOT_FOUND, { error: 'テストが見つかりません', status: 404 })

  const q = await db.get<{ idx: number; snapshot: string }>(sql`
    SELECT idx, snapshot FROM session_questions
     WHERE session_id = ${s.id} AND result = 0
     ORDER BY idx LIMIT 1
  `)
  const answered = await db.get<{ n: number }>(
    sql`SELECT COUNT(*) AS n FROM session_questions WHERE session_id = ${s.id} AND result <> 0`,
  )

  // 端数はミリ秒の整数で切り上げる（秒の浮動小数で割ると、ちょうどの秒が 1 秒多く出る）
  const remainingSec = s.timeLimitSec
    ? Math.max(0, Math.ceil(((s.startedAt + s.timeLimitSec) * 1000 - Date.now()) / 1000))
    : null
  const record = {
    id: s.id,
    kind: s.kind,
    scopeLabel: s.scopeLabel,
    questionCount: s.questionCount,
    // 通し受験（kind='mock' かつ回の指定あり）は原本どおり全問出しているので、
    // 画面側で「同一の問題が n 回…」を出さない。その判別に使う。
    sourceExam: s.sourceExam,
  }

  // 締めた・破棄したテストは、未回答の行が残っていても出題しない（BR-034）。
  // 古い案内や残った URL をたどった利用者には、終わっていることだけを返す。
  // 破棄したテストは行そのものが無いので上の 404 で終わる。
  if (s.status !== 'in_progress' || !q || isExpired(s)) {
    return c.json({
      session: record,
      question: null,
      finished: true,
      expired: isExpired(s),
      answered: answered?.n ?? 0,
      remainingSec,
    })
  }

  const snap = JSON.parse(q.snapshot)
  return c.json({
    session: record,
    question: {
      idx: q.idx,
      text: snap.text,
      choices: snap.choices,
      citation: snap.citation,
      modified: snap.modified ?? false,
      hasFigure: snap.hasFigure,
      figureDescription: snap.figureDescription,
      figureImage: snap.figureImage ?? null,
      // 古いスナップショットには入っていないので既定値を置く
      timesAsked: snap.timesAsked ?? 1,
      otherCitations: snap.otherCitations ?? [],
    },
    answered: answered?.n ?? 0,
    remainingSec,
    finished: false,
  })
})

const answerBody = z.object({
  idx: z.number().int().min(0),
  answer: z.enum(['ア', 'イ', 'ウ', 'エ']),
})

/** 1問回答する。採点は**出題時スナップショット**に対して行う。 */
// @implements REQ-061, REQ-064, REQ-066, REQ-067, REQ-072, REQ-119, REQ-250, REQ-253, BR-020, BR-022, BR-023
// @operation UC-004#answerQuestion
sessionRoutes.post('/:id/answer', async (c) => {
  const raw = await c.req.json().catch(() => null)
  const parsed = answerBody.safeParse(raw)
  if (!parsed.success) return refuse(c, ErrorCode.INVALID_INPUT, { error: bodyErrorMessage(parsed.error, raw, ANSWER_LABELS), status: 400 })

  const db = getDb(c.env)
  const userId = c.get('user').id
  const s = await loadSession(db, userId, c.req.param('id'))
  if (!s) return refuse(c, ErrorCode.NOT_FOUND, { error: 'テストが見つかりません', status: 404 })
  if (s.status !== 'in_progress') return refuse(c, ErrorCode.CONFLICT, { error: 'このテストは終了しています', status: 409 })
  if (isExpired(s)) return refuse(c, ErrorCode.CONFLICT, { error: '制限時間を過ぎています', status: 409 })

  const current = await db.get<{
    id: string
    idx: number
    snapshot: string
  } & ExplanationColumns>(sql`
    SELECT sq.id AS id, sq.idx AS idx, sq.snapshot AS snapshot,
           qe.correct_reason AS explCorrectReason, qe.choices_json AS explChoicesJson
      FROM session_questions sq
      JOIN past_questions q ON q.id = sq.question_id
      LEFT JOIN question_explanations qe ON qe.content_key = q.content_key
     WHERE sq.session_id = ${s.id} AND sq.result = 0
     ORDER BY sq.idx LIMIT 1
  `)
  if (!current) return refuse(c, ErrorCode.CONFLICT, { error: '未回答の問題がありません', status: 409 })

  // 中断・再開でクライアントとサーバの位置がずれたまま採点すると、
  // 別の問題に答えが記録されてしまう。ずれていたら採点しない。
  if (current.idx !== parsed.data.idx) {
    return refuse(c, ErrorCode.CONFLICT, { error: '表示中の問題が最新ではありません', status: 409 })
  }

  const snap = JSON.parse(current.snapshot)
  const correct = snap.answer === parsed.data.answer
  // 未回答の SELECT から UPDATE までの間に同じ位置への別の回答が記録されうる。
  // 未回答の行だけを書き換え、書き換えた行が無ければ先に記録された回答を残して断る。
  // @implements REQ-066
  const written = await db
    .update(schema.sessionQuestions)
    .set({
      userAnswer: parsed.data.answer,
      result: correct ? 1 : 2,
      answeredAt: sql`(unixepoch())`,
    })
    .where(and(eq(schema.sessionQuestions.id, current.id), eq(schema.sessionQuestions.result, 0)))
  if (written.meta.changes === 0) {
    return refuse(c, ErrorCode.CONFLICT, { error: '同じ問題への回答が先に記録されています', status: 409 })
  }

  const remaining = await db.get<{ n: number }>(
    sql`SELECT COUNT(*) AS n FROM session_questions WHERE session_id = ${s.id} AND result = 0`,
  )
  const left = remaining?.n ?? 0
  // 模試は締めるまで正誤・正解・解説を渡さない。
  // @implements REQ-343, BR-021
  if (s.kind === 'mock') return c.json({ remaining: left, finished: left === 0 })
  // 演習の解説は答え合わせの応答に載せる（出題には載せない）。まだ解説が無い問題は null。
  return c.json({
    correct,
    correctAnswer: snap.answer,
    explanation: explanationOf(current),
    remaining: left,
    finished: left === 0,
  })
})

/** 集計して締める。分野別の正答率も出す（合否は分野単位の AND 条件のため）。 */
async function finalize(db: ReturnType<typeof getDb>, sessionId: string) {
  const rows = await db.all<{ field: string | null; total: number; correct: number }>(sql`
    SELECT s.field AS field,
           COUNT(*) AS total,
           SUM(CASE WHEN sq.result = 1 THEN 1 ELSE 0 END) AS correct
      FROM session_questions sq
      LEFT JOIN topic_questions tq ON tq.question_id = sq.question_id
      LEFT JOIN topics t ON t.id = tq.topic_id
      LEFT JOIN syllabus_items s ON s.id = t.syllabus_item_id
     WHERE sq.session_id = ${sessionId}
     GROUP BY s.field
  `)
  const total = await db.get<{ total: number; correct: number }>(sql`
    SELECT COUNT(*) AS total, SUM(CASE WHEN result = 1 THEN 1 ELSE 0 END) AS correct
      FROM session_questions WHERE session_id = ${sessionId}
  `)
  return { byField: rows.filter((r) => r.field), total: total ?? { total: 0, correct: 0 } }
}

// @implements REQ-069, REQ-073, REQ-075, REQ-254, BR-024
// @operation UC-004#finishSession
sessionRoutes.post('/:id/finish', async (c) => {
  const db = getDb(c.env)
  const userId = c.get('user').id
  const s = await loadSession(db, userId, c.req.param('id'))
  if (!s) return refuse(c, ErrorCode.NOT_FOUND, { error: 'テストが見つかりません', status: 404 })

  // 締めたテストは、最初の締めで確定した正答数をそのまま返す（BR-024）。
  // 記録から数え直すと、確定後に記録が変わった場合に確定した結果と食い違う。
  if (s.status !== 'in_progress') {
    return c.json({ ok: true, correct: s.correctCount ?? 0, total: s.questionCount })
  }

  const agg = await finalize(db, s.id)
  await db
    .update(schema.sessions)
    .set({
      status: 'completed',
      correctCount: agg.total.correct,
      finishedAt: sql`(unixepoch())`,
    })
    .where(eq(schema.sessions.id, s.id))
  return c.json({ ok: true, correct: agg.total.correct, total: agg.total.total })
})

/** 結果の詳細。間違えた問題から論点へ戻れるようにする。 */
// @implements REQ-115, REQ-120, REQ-121, REQ-252
// @operation UC-004#getSessionResult
sessionRoutes.get('/:id', async (c) => {
  const db = getDb(c.env)
  const userId = c.get('user').id
  const s = await loadSession(db, userId, c.req.param('id'))
  if (!s) return refuse(c, ErrorCode.NOT_FOUND, { error: 'テストが見つかりません', status: 404 })
  // 終わっていない回の結果は返さない。URL を直に開けば、まだ答えていない問題の
  // 正解と解説がそのまま読めてしまう（過去問実践の途中でも開ける）。
  if (s.status !== 'completed') {
    return refuse(c, ErrorCode.NOT_FOUND, { error: 'このテストはまだ終了していません', status: 404 })
  }

  const cfg = await settings(db, c.env)
  const agg = await finalize(db, s.id)

  const items = await db.all<{
    idx: number
    snapshot: string
    userAnswer: string | null
    result: number
    topicId: number | null
    topicTerm: string | null
  } & ExplanationColumns>(sql`
    SELECT sq.idx AS idx, sq.snapshot AS snapshot, sq.user_answer AS userAnswer,
           sq.result AS result, t.id AS topicId, t.term AS topicTerm,
           qe.correct_reason AS explCorrectReason, qe.choices_json AS explChoicesJson
      FROM session_questions sq
      JOIN past_questions q ON q.id = sq.question_id
      -- 解説は content_key（主キー）で結ぶ。通し受験は100問あるので、
      -- 別クエリにすると往復が増える。ここで一緒に取れば0回で済む。
      LEFT JOIN question_explanations qe ON qe.content_key = q.content_key
      LEFT JOIN topic_questions tq ON tq.question_id = sq.question_id AND tq.is_primary = 1
      LEFT JOIN topics t ON t.id = tq.topic_id
     WHERE sq.session_id = ${s.id}
     ORDER BY sq.idx
  `)

  const overallPct = agg.total.total ? Math.round((agg.total.correct / agg.total.total) * 100) : 0
  const fields = agg.byField.map((f) => ({
    field: f.field as string,
    total: f.total,
    correct: f.correct,
    pct: f.total ? Math.round((f.correct / f.total) * 100) : 0,
  }))
  // 合格条件は試験で違う。
  //   IT パスポート: 総合600点 **かつ** 各分野300点（素点の割合に読み替えた近似）
  //   応用情報 午前: 総合60%のみ。分野ごとの足切りは無い
  // 分野の足切りがある試験で AND を落とすと、落ちる人に受かると言ってしまう。
  // IRT のスコアは再現できないので、画面にもその旨を出す。
  const e = examOf(c.env.EXAM)
  const passed =
    overallPct >= cfg.passOverallPct &&
    (!e.fieldThreshold || fields.every((f) => f.pct >= cfg.passFieldPct))

  const expired = isExpired(s)

  return c.json({
    session: {
      id: s.id,
      userId: s.userId,
      kind: s.kind,
      status: s.status,
      sourceExam: s.sourceExam,
      scopeLabel: s.scopeLabel,
      timeLimitSec: s.timeLimitSec,
      questionCount: s.questionCount,
      correctCount: s.correctCount,
      startedAt: s.startedAt,
      finishedAt: s.finishedAt,
    },
    overall: { total: agg.total.total, correct: agg.total.correct, pct: overallPct },
    fields,
    passed,
    expired,
    criteria: { overallPct: cfg.passOverallPct, fieldPct: cfg.passFieldPct },
    approximation:
      'IPA の合否は項目応答理論（IRT）で算出され換算式が非公開のため、ここでの点数は素点による目安です。',
    items: items.map((i) => {
      const snap = JSON.parse(i.snapshot)
      return {
        idx: i.idx,
        text: snap.text,
        choices: snap.choices,
        answer: snap.answer,
        userAnswer: i.userAnswer,
        result: i.result,
        citation: snap.citation,
        modified: snap.modified ?? false,
        hasFigure: snap.hasFigure,
        figureDescription: snap.figureDescription,
        figureImage: snap.figureImage ?? null,
        // 古いスナップショットには入っていないので既定値を置く
        timesAsked: snap.timesAsked ?? 1,
        otherCitations: snap.otherCitations ?? [],
        topicId: i.topicId,
        topicTerm: i.topicTerm,
        // 模試（通し受験）にも出す。DupBadge は原本どおりの出題を崩すので出さないが、
        // 解説は「なぜ間違えたか」を返すものなので、むしろ模試のほうが要る。
        explanation: explanationOf(i),
      }
    }),
  })
})

/** 受験履歴。 */
// @implements REQ-095, REQ-096, REQ-097
// @operation UC-007#listExamHistory
sessionRoutes.get('/', async (c) => {
  const db = getDb(c.env)
  const userId = c.get('user').id
  const rows = await db.all<{
    id: string
    kind: string
    scopeLabel: string
    questionCount: number
    correctCount: number | null
    startedAt: number
    finishedAt: number | null
    sourceExam: string | null
  }>(sql`
    SELECT id, kind, scope_label AS scopeLabel, question_count AS questionCount,
           correct_count AS correctCount, started_at AS startedAt, finished_at AS finishedAt,
           source_exam AS sourceExam
      FROM sessions
     WHERE user_id = ${userId} AND status = 'completed'
     ORDER BY finished_at DESC
     LIMIT 50
  `)
  return c.json({
    sessions: rows.map((r) => ({
      id: r.id,
      kind: r.kind,
      scopeLabel: r.scopeLabel,
      questionCount: r.questionCount,
      correctCount: r.correctCount,
      startedAt: r.startedAt,
      finishedAt: r.finishedAt,
      sourceExam: r.sourceExam,
    })),
  })
})
