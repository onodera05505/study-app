import { sql, type SQL } from 'drizzle-orm'

export const JST_OFFSET_SEC = 9 * 60 * 60

export const UNDERSTOOD_CORRECT_DAYS = 2

export function countedAnswers(userId: string): SQL {
  return sql`
    SELECT sq.question_id AS question_id,
           COALESCE(q.content_key, q.id) AS qkey,
           q.content_key AS ck,
           CASE WHEN se.kind = 'mock' THEN se.finished_at ELSE sq.answered_at END AS at,
           sq.result AS result,
           sq.session_id AS session_id,
           sq.idx AS idx
      FROM session_questions sq
      JOIN sessions se ON se.id = sq.session_id
      JOIN past_questions q ON q.id = sq.question_id
     WHERE se.user_id = ${userId}
       AND sq.result IN (1, 2)
       AND (CASE WHEN se.kind = 'mock' THEN se.finished_at ELSE sq.answered_at END) IS NOT NULL
       AND (se.kind <> 'mock' OR se.status = 'completed')`
}

export function answeredAfter(a: string, b: string): SQL {
  const x = sql.raw(a)
  const y = sql.raw(b)
  return sql`(${x}.at > ${y}.at OR (${x}.at = ${y}.at AND ${x}.session_id = ${y}.session_id AND ${x}.idx > ${y}.idx))`
}

export function latestFirst(a: string): SQL {
  const x = sql.raw(a)
  return sql`${x}.at DESC, ${x}.idx DESC, ${x}.session_id DESC`
}

function judgedStatusTable(userId: string): SQL {
  return sql`
    WITH ans AS (${countedAnswers(userId)}),
    ta AS (
      SELECT DISTINCT tq.topic_id AS topic_id, a.session_id AS session_id, a.idx AS idx, a.at AS at, a.result AS result
        FROM ans a
        JOIN past_questions q2 ON (a.ck IS NOT NULL AND q2.content_key = a.ck) OR (a.ck IS NULL AND q2.id = a.question_id)
        JOIN topic_questions tq ON tq.question_id = q2.id
    ),
    agg AS (
      SELECT topic_id, MAX(at) AS last_at, MAX(CASE WHEN result = 2 THEN at END) AS last_wrong
        FROM ta GROUP BY topic_id
    ),
    latest AS (
      SELECT topic_id, result FROM (
        SELECT l.topic_id AS topic_id, l.result AS result,
               ROW_NUMBER() OVER (PARTITION BY l.topic_id ORDER BY ${latestFirst('l')}) AS rn
          FROM ta l
      ) WHERE rn = 1
    ),
    lastw AS (
      SELECT w.topic_id AS topic_id, w.at AS at,
             CASE WHEN COUNT(DISTINCT w.session_id) = 1 THEN MAX(w.session_id) END AS session_id,
             MAX(w.idx) AS idx
        FROM ta w JOIN agg ON agg.topic_id = w.topic_id AND w.at = agg.last_wrong
       WHERE w.result = 2
       GROUP BY w.topic_id
    ),
    days AS (
      SELECT c.topic_id AS topic_id, COUNT(DISTINCT date(c.at + ${JST_OFFSET_SEC}, 'unixepoch')) AS n
        FROM ta c LEFT JOIN lastw ON lastw.topic_id = c.topic_id
       WHERE c.result = 1 AND (lastw.topic_id IS NULL OR ${answeredAfter('c', 'lastw')})
       GROUP BY c.topic_id
    ),
    judged AS (
      SELECT agg.topic_id AS topic_id, agg.last_at AS last_at,
             CASE WHEN latest.result = 2 THEN 1
                  WHEN COALESCE(days.n, 0) >= ${UNDERSTOOD_CORRECT_DAYS} THEN 3
                  ELSE 2 END AS status
        FROM agg
        JOIN latest ON latest.topic_id = agg.topic_id
        LEFT JOIN days ON days.topic_id = agg.topic_id
    ),
    rec AS (SELECT topic_id, status, updated_at FROM progress WHERE user_id = ${userId}),
    keyed AS (SELECT topic_id FROM rec UNION SELECT topic_id FROM judged)
    SELECT keyed.topic_id AS topic_id,
           CASE WHEN r.topic_id IS NOT NULL AND (j.last_at IS NULL OR j.last_at <= r.updated_at)
                THEN r.status ELSE j.status END AS status,
           CASE WHEN r.topic_id IS NOT NULL AND (j.last_at IS NULL OR j.last_at <= r.updated_at)
                THEN 'override' ELSE 'auto' END AS source
      FROM keyed
      LEFT JOIN rec r ON r.topic_id = keyed.topic_id
      LEFT JOIN judged j ON j.topic_id = keyed.topic_id`
}

export function joinStatus(userId: string, roadmap: boolean): SQL {
  const table = roadmap
    ? sql`SELECT topic_id, status, NULL AS source FROM progress WHERE user_id = ${userId}`
    : judgedStatusTable(userId)
  return sql`LEFT JOIN (${table}) ts ON ts.topic_id = t.id`
}

export function stageOf(roadmap: boolean): SQL {
  return roadmap ? sql`COALESCE(ts.status, 1)` : sql`COALESCE(ts.status, 0)`
}

export function statusOf(roadmap: boolean): SQL {
  return roadmap ? sql`ts.status` : stageOf(false)
}

export function statusSourceOf(roadmap: boolean): SQL {
  return roadmap ? sql`NULL` : sql`COALESCE(ts.source, 'auto')`
}

export function notUnderstood(roadmap: boolean): SQL {
  return sql`${stageOf(roadmap)} < 3`
}
