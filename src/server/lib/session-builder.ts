import { sql } from 'drizzle-orm'
import { roundScopeNameOf, type RoadmapSpec } from '../../shared/exam'
import type { Db } from './db'
import { allTopicRounds, orderedRounds } from './rounds'
import { countedAnswers, joinStatus, latestFirst } from './understanding'

export type QuestionRow = {
  id: string
  text: string
  choices: string
  answer: string
  hasFigure: number
  figureDescription: string | null
  figureImage: string | null
  citation: string
  modified: number
  examLabel: string
  number: number
  field: string | null
  exam: string
  contentKey: string | null
  timesAsked?: number
  otherCitations?: string[]
}

export const SEASON_RANK: Readonly<Record<string, number>> = { h: 0, tokubetsu: 1, o: 2, a: 3 }
const SEASON_RANK_YEAR_ROUND = 4
const SEASON_SUFFIX = new RegExp(`(${Object.keys(SEASON_RANK).join('|')})$`)

export function compareExam(a: string, b: string): number {
  const year = (x: string) => Number(x.slice(0, 4)) || 0
  const season = (x: string) => {
    const m = SEASON_SUFFIX.exec(x)
    return m ? SEASON_RANK[m[1]] : SEASON_RANK_YEAR_ROUND
  }
  return year(a) - year(b) || season(a) - season(b)
}

type Dedupable = { id: string; exam: string; contentKey: string | null; citation: string }

export function dedupe<T extends Dedupable>(
  rows: T[],
): (T & { timesAsked: number; otherCitations: string[] })[] {
  const byId = new Map<string, T>()
  for (const r of rows) if (!byId.has(r.id)) byId.set(r.id, r)

  const groups = new Map<string, T[]>()
  for (const r of byId.values()) {
    const key = r.contentKey ?? r.id
    const g = groups.get(key)
    if (g) g.push(r)
    else groups.set(key, [r])
  }

  return [...groups.values()].map((g) => {
    const sorted = [...g].sort((a, b) => compareExam(b.exam, a.exam))
    const [head, ...rest] = sorted
    return {
      ...head,
      timesAsked: sorted.length,
      otherCitations: rest.map((r) => r.citation),
    }
  })
}

async function masteredKeys(db: Db, userId: string, streak: number): Promise<Set<string>> {
  if (streak <= 0) return new Set()
  const rows = await db.all<{ qkey: string }>(sql`
    WITH ranked AS (
      SELECT COALESCE(q.content_key, q.id) AS qkey,
             sq.result      AS result,
             ROW_NUMBER() OVER (PARTITION BY COALESCE(q.content_key, q.id)
                                ORDER BY sq.answered_at DESC) AS rn
        FROM session_questions sq
        JOIN sessions s ON s.id = sq.session_id
        JOIN past_questions q ON q.id = sq.question_id
       WHERE s.user_id = ${userId} AND sq.result <> 0
    )
    SELECT qkey AS qkey
      FROM ranked
     WHERE rn <= ${streak}
     GROUP BY qkey
    HAVING COUNT(*) = ${streak} AND MIN(result) = 1 AND MAX(result) = 1
  `)
  return new Set(rows.map((r) => r.qkey))
}

function shuffle<T>(items: T[]): T[] {
  const a = [...items]
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1))
    ;[a[i], a[j]] = [a[j], a[i]]
  }
  return a
}

async function fetchQuestions(db: Db, where: ReturnType<typeof sql>): Promise<QuestionRow[]> {
  return db.all<QuestionRow>(sql`
    SELECT DISTINCT q.id AS id, q.text AS text, q.choices AS choices, q.answer AS answer,
           q.has_figure AS hasFigure, q.figure_description AS figureDescription,
           q.figure_image AS figureImage,
           q.citation AS citation, q.modified AS modified,
           q.exam_label AS examLabel, q.number AS number,
           q.content_key AS contentKey, q.exam AS exam,
           s.field AS field
      FROM past_questions q
      LEFT JOIN topic_questions tq ON tq.question_id = q.id
      LEFT JOIN topics t ON t.id = tq.topic_id
      LEFT JOIN syllabus_items s ON s.id = t.syllabus_item_id
     ${where}
  `)
}

export type BuildInput = {
  kind: 'drill' | 'field' | 'middle' | 'review' | 'mock'
  topicId?: number
  field?: string
  middleNo?: number
  exam?: string
  size: number
  masteredStreak: number
  fieldRatio: Record<string, number>
  roadmap?: { key: string; spec: RoadmapSpec | undefined }
}

export type BuildResult = {
  questions: QuestionRow[]
  scopeLabel: string
  sourceExam: string | null
}

async function buildRoundCheck(
  db: Db,
  round: string,
  roadmap: { key: string; spec: RoadmapSpec | undefined },
): Promise<BuildResult> {
  const topics = await allTopicRounds(db)
  const ids = topics.filter((t) => t.round === round).map((t) => t.id)
  const rows = ids.length
    ? await fetchQuestions(db, sql`WHERE tq.topic_id IN (SELECT value FROM json_each(${JSON.stringify(ids)}))`)
    : []
  const byId = new Map<string, QuestionRow>()
  for (const r of rows) byId.set(r.id, r)
  const ordered = [...byId.values()].sort((a, b) => (a.exam < b.exam ? -1 : a.exam > b.exam ? 1 : 0) || a.number - b.number)
  const at = orderedRounds(topics, roadmap.spec).get(round)
  return {
    questions: ordered,
    scopeLabel: roundScopeNameOf(roadmap.spec, {
      extra: round === roadmap.spec?.extraRoundId,
      day: at?.day ?? 0,
      label: at?.label ?? null,
    }),
    sourceExam: round,
  }
}

export async function buildQuestions(
  db: Db,
  userId: string,
  input: BuildInput,
): Promise<BuildResult> {
  const mastered = await masteredKeys(db, userId, input.masteredStreak)
  const drop = (rows: QuestionRow[]) => {
    const kept = rows.filter((r) => !mastered.has(r.contentKey ?? r.id))
    return kept.length > 0 ? kept : rows
  }

  if (input.kind === 'mock') {
    if (input.exam && input.roadmap) return buildRoundCheck(db, input.exam, input.roadmap)
    if (input.exam) {
      const rows = await fetchQuestions(db, sql`WHERE q.exam = ${input.exam}`)
      const byNumber = new Map<string, QuestionRow>()
      for (const r of rows) byNumber.set(r.id, r)
      const ordered = [...byNumber.values()].sort((a, b) => a.number - b.number)
      return {
        questions: ordered,
        scopeLabel: `${ordered[0]?.examLabel ?? input.exam} を通しで受験`,
        sourceExam: input.exam,
      }
    }
    const pool = dedupe(await fetchQuestions(db, sql``))
    const avail = drop(pool)
    const picked: QuestionRow[] = []
    for (const [field, count] of Object.entries(input.fieldRatio)) {
      const inField = shuffle(avail.filter((q) => q.field === field))
      picked.push(...inField.slice(0, count))
    }
    if (picked.length < input.size) {
      const chosen = new Set(picked.map((q) => q.id))
      picked.push(
        ...shuffle(avail.filter((q) => !chosen.has(q.id))).slice(0, input.size - picked.length),
      )
    }
    return {
      questions: shuffle(picked).slice(0, input.size),
      scopeLabel: `全範囲からランダム${input.size}問`,
      sourceExam: null,
    }
  }

  if (input.kind === 'drill' && input.topicId) {
    const rows = await fetchQuestions(db, sql`WHERE tq.topic_id = ${input.topicId}`)
    const term = await db.get<{ term: string }>(
      sql`SELECT term FROM topics WHERE id = ${input.topicId}`,
    )
    return {
      questions: shuffle(drop(dedupe(rows))).slice(0, input.size),
      scopeLabel: `論点「${term?.term ?? ''}」`,
      sourceExam: null,
    }
  }

  if (input.kind === 'middle' && input.middleNo !== undefined) {
    const rows = await fetchQuestions(db, sql`WHERE s.middle_no = ${input.middleNo}`)
    const middle = await db.get<{ middle: string }>(
      sql`SELECT middle FROM syllabus_items WHERE middle_no = ${input.middleNo} LIMIT 1`,
    )
    return {
      questions: shuffle(drop(dedupe(rows))).slice(0, input.size),
      scopeLabel: `単元「${middle?.middle ?? ''}」`,
      sourceExam: null,
    }
  }

  if (input.kind === 'field' && input.field) {
    const rows = await fetchQuestions(db, sql`WHERE s.field = ${input.field}`)
    return {
      questions: shuffle(drop(dedupe(rows))).slice(0, input.size),
      scopeLabel: `分野「${input.field}」`,
      sourceExam: null,
    }
  }

  const wrong = await db.all<QuestionRow>(sql`
    WITH ans AS (${countedAnswers(userId)}),
    w AS (
      SELECT a.question_id AS question_id, a.at AS at, a.session_id AS session_id, a.idx AS idx,
             ROW_NUMBER() OVER (PARTITION BY a.qkey ORDER BY ${latestFirst('a')}) AS rn
        FROM ans a
       WHERE a.result = 2
    )
    SELECT q.id AS id, q.text AS text, q.choices AS choices, q.answer AS answer,
           q.has_figure AS hasFigure, q.figure_description AS figureDescription,
           q.figure_image AS figureImage,
           q.citation AS citation, q.modified AS modified,
           q.exam_label AS examLabel, q.number AS number,
           q.content_key AS contentKey, q.exam AS exam,
           NULL AS field,
           w.at AS lastAnsweredAt
      FROM w
      JOIN past_questions q ON q.id = w.question_id
     WHERE w.rn = 1
     ORDER BY ${latestFirst('w')}
     LIMIT ${input.size}
  `)

  const weakRows = await db.all<QuestionRow>(sql`
    SELECT q.id AS id, q.text AS text, q.choices AS choices, q.answer AS answer,
           q.has_figure AS hasFigure, q.figure_description AS figureDescription,
           q.figure_image AS figureImage,
           q.citation AS citation, q.modified AS modified,
           q.exam_label AS examLabel, q.number AS number,
           q.content_key AS contentKey, q.exam AS exam,
           si.field AS field
      FROM topics t
      ${joinStatus(userId, !!input.roadmap)}
      JOIN topic_questions tq ON tq.topic_id = t.id
      JOIN past_questions q ON q.id = tq.question_id
      LEFT JOIN syllabus_items si ON si.id = t.syllabus_item_id
     WHERE ts.status IN (1, 2)
     ORDER BY t.question_count DESC, t.id
     LIMIT ${input.size * 5}
  `)
  const already = new Set(wrong.map((r) => r.contentKey ?? r.id))
  const weak = dedupe(weakRows).filter((r) => !already.has(r.contentKey ?? r.id))
  const picked = drop([...wrong, ...weak]).slice(0, input.size)
  return {
    questions: await annotateTimesAsked(db, picked),
    scopeLabel: '間違えた問題の復習',
    sourceExam: null,
  }
}

async function annotateTimesAsked(db: Db, rows: QuestionRow[]): Promise<QuestionRow[]> {
  const keys = rows.map((r) => r.contentKey).filter((k): k is string => !!k)
  if (keys.length === 0) return rows.map((r) => ({ ...r, timesAsked: 1, otherCitations: [] }))
  const all = await db.all<{ id: string; contentKey: string; citation: string; exam: string }>(sql`
    SELECT id, content_key AS contentKey, citation, exam
      FROM past_questions
     WHERE content_key IN (${sql.join(keys.map((k) => sql`${k}`), sql`, `)})
  `)
  const byKey = new Map<string, typeof all>()
  for (const r of all) {
    const g = byKey.get(r.contentKey)
    if (g) g.push(r)
    else byKey.set(r.contentKey, [r])
  }
  return rows.map((r) => {
    const g = r.contentKey ? byKey.get(r.contentKey) : undefined
    if (!g || g.length <= 1) return { ...r, timesAsked: 1, otherCitations: [] }
    const others = g
      .filter((x) => x.id !== r.id)
      .sort((a, b) => compareExam(b.exam, a.exam))
      .map((x) => x.citation)
    return { ...r, timesAsked: g.length, otherCitations: others }
  })
}

export function snapshotOf(q: QuestionRow) {
  return {
    text: q.text,
    choices: JSON.parse(q.choices) as Record<string, string>,
    answer: q.answer,
    citation: q.citation,
    modified: !!q.modified,
    hasFigure: !!q.hasFigure,
    figureDescription: q.figureDescription,
    figureImage: q.figureImage,
    examLabel: q.examLabel,
    number: q.number,
    timesAsked: q.timesAsked ?? 1,
    otherCitations: q.otherCitations ?? [],
  }
}
