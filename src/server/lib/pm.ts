import { sql } from 'drizzle-orm'
import type { Db } from './db'

export const PM_CASE_ID = /^[0-9]{4}[hr][0-9]{2}[aho]-pm(0[1-9]|1[01])$/
export const PM_ITEM_ID = /^[0-9]{4}[hr][0-9]{2}[aho]-pm(0[1-9]|1[01])-s[0-9]+(-[0-9]+)?(-([a-z]+|[ア-ン]))?$/
export const PM_POINT_ID = /^p[0-9]+$/
export const PM_ANSWER_MAX_LENGTH = 400

export type PmItemRow = {
  id: string
  parentId: string | null
  level: number
  label: string
  position: number
  prompt: string | null
  answerForm: string | null
  charLimit: number | null
  choicesJson: string | null
  choose: string
}

export type PmPoint = { id: string; text: string }

export async function caseItems(db: Db, caseId: string, current = false): Promise<PmItemRow[]> {
  const rows = await db.all<PmItemRow>(sql`
    SELECT id, parent_id AS parentId, level, label, position, prompt,
           answer_form AS answerForm, char_limit AS charLimit, choices_json AS choicesJson, choose
      FROM pm_items
     WHERE case_id = ${caseId} ${current ? sql`AND retired = 0` : sql``}
  `)
  return treeOrder(rows)
}

function treeOrder(rows: PmItemRow[]): PmItemRow[] {
  const children = new Map<string | null, PmItemRow[]>()
  for (const r of rows) children.set(r.parentId, [...(children.get(r.parentId) ?? []), r])
  const out: PmItemRow[] = []
  const walk = (parent: string | null) => {
    const kids = (children.get(parent) ?? []).sort((a, b) => a.position - b.position)
    for (const k of kids) {
      out.push(k)
      walk(k.id)
    }
  }
  walk(null)
  return out
}

export function leafIdsOf(items: PmItemRow[]): string[] {
  const parents = new Set(items.map((i) => i.parentId))
  return items.filter((i) => !parents.has(i.id)).map((i) => i.id)
}

type AttemptRow = {
  id: string
  caseId: string
  status: 'answering' | 'revealed' | 'scored'
  startedAt: number
  savedAt: number | null
  revealedAt: number | null
  scoredAt: number | null
}

type AnswerRow = {
  itemId: string
  answerText: string
  answerExample: string | null
  answerAltsJson: string | null
  answerNote: string | null
  pointsJson: string | null
  selfScore: number | null
  pointsCheckedJson: string | null
  whereToReadJson: string | null
  reasoning: string | null
  pitfallsJson: string | null
}

export type PmAnswerSnapshot = { itemId: string; points: PmPoint[] }

export async function ownAttempt(db: Db, userId: string, id: string): Promise<AttemptRow | undefined> {
  return db.get<AttemptRow>(sql`
    SELECT id, case_id AS caseId, status, started_at AS startedAt, saved_at AS savedAt,
           revealed_at AS revealedAt, scored_at AS scoredAt
      FROM pm_attempts
     WHERE id = ${id} AND user_id = ${userId}
  `)
}

export async function openAttempt(db: Db, userId: string, caseId: string): Promise<AttemptRow | undefined> {
  return db.get<AttemptRow>(sql`
    SELECT id, case_id AS caseId, status, started_at AS startedAt, saved_at AS savedAt,
           revealed_at AS revealedAt, scored_at AS scoredAt
      FROM pm_attempts
     WHERE user_id = ${userId} AND case_id = ${caseId} AND status <> 'scored'
  `)
}

async function answerRows(db: Db, attempt: AttemptRow): Promise<AnswerRow[]> {
  const [rows, items] = await Promise.all([
    db.all<AnswerRow>(sql`
      SELECT x.item_id AS itemId, x.answer_text AS answerText, x.answer_example AS answerExample,
             x.answer_alts_json AS answerAltsJson, x.answer_note AS answerNote, x.points_json AS pointsJson, x.self_score AS selfScore,
             x.points_checked_json AS pointsCheckedJson, e.where_to_read_json AS whereToReadJson,
             e.reasoning AS reasoning, e.pitfalls_json AS pitfallsJson
        FROM pm_attempt_answers x
        LEFT JOIN pm_explanations e ON e.item_id = x.item_id
       WHERE x.attempt_id = ${attempt.id}
    `),
    caseItems(db, attempt.caseId),
  ])
  const order = new Map(items.map((i, n) => [i.id, n]))
  return rows.sort((a, b) => order.get(a.itemId)! - order.get(b.itemId)!)
}

export async function answerSnapshots(db: Db, attempt: AttemptRow): Promise<PmAnswerSnapshot[]> {
  const rows = await answerRows(db, attempt)
  return rows.map((r) => ({ itemId: r.itemId, points: JSON.parse(r.pointsJson as string) as PmPoint[] }))
}

async function topicsOf(db: Db, itemIds: string[]): Promise<Map<string, { id: number; term: string }[]>> {
  const out = new Map<string, { id: number; term: string }[]>()
  if (itemIds.length === 0) return out
  const rows = await db.all<{ itemId: string; id: number; term: string }>(sql`
    SELECT it.item_id AS itemId, t.id AS id, t.term AS term
      FROM pm_item_topics it
      JOIN topics t ON t.id = it.topic_id
     WHERE it.item_id IN (${sql.join(itemIds.map((i) => sql`${i}`), sql`, `)})
     ORDER BY it.position
  `)
  for (const r of rows) out.set(r.itemId, [...(out.get(r.itemId) ?? []), { id: r.id, term: r.term }])
  return out
}

async function caseReviewOf(db: Db, caseId: string) {
  const row = await db.get<{ intent: string; review: string | null; source: string }>(sql`
    SELECT intent, review, source FROM pm_case_reviews WHERE case_id = ${caseId}
  `)
  return row ? { intent: row.intent, review: row.review, source: row.source } : null
}

async function revealOf(db: Db, attempt: AttemptRow, rows: AnswerRow[]) {
  const [topics, caseReview] = await Promise.all([
    topicsOf(
      db,
      rows.filter((r) => r.reasoning !== null).map((r) => r.itemId),
    ),
    caseReviewOf(db, attempt.caseId),
  ])
  return {
    items: rows.map((r) => ({
      itemId: r.itemId,
      answerExample: {
        text: r.answerExample as string,
        alternatives: JSON.parse(r.answerAltsJson as string) as string[],
        ...(r.answerNote === null ? {} : { note: r.answerNote }),
      },
      points: JSON.parse(r.pointsJson as string) as PmPoint[],
      explanation:
        r.reasoning === null
          ? null
          : {
              whereToRead: JSON.parse(r.whereToReadJson as string) as unknown[],
              reasoning: r.reasoning,
              pitfalls: JSON.parse(r.pitfallsJson as string) as string[],
              topics: topics.get(r.itemId) ?? [],
            },
    })),
    caseReview,
  }
}

function tallyOf(scores: number[]) {
  return {
    good: scores.filter((s) => s === 2).length,
    partial: scores.filter((s) => s === 1).length,
    bad: scores.filter((s) => s === 0).length,
  }
}

export async function attemptBody(db: Db, attempt: AttemptRow) {
  const rows = await answerRows(db, attempt)
  const scored = attempt.status === 'scored'
  return {
    id: attempt.id,
    caseId: attempt.caseId,
    status: attempt.status,
    startedAt: attempt.startedAt,
    savedAt: attempt.savedAt,
    revealedAt: attempt.revealedAt,
    scoredAt: attempt.scoredAt,
    answers: rows.map((r) => ({ itemId: r.itemId, text: r.answerText })),
    reveal: attempt.status === 'answering' ? null : await revealOf(db, attempt, rows),
    scores: scored
      ? rows.map((r) => ({
          itemId: r.itemId,
          selfScore: r.selfScore as number,
          pointsChecked: JSON.parse(r.pointsCheckedJson as string) as string[],
        }))
      : null,
    tally: scored ? tallyOf(rows.map((r) => r.selfScore as number)) : null,
  }
}
