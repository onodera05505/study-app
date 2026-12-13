import { sql, type SQL } from 'drizzle-orm'
import type { Db } from './db'
import { joinStatus, notUnderstood } from './understanding'

export type NextTopic = { id: number; term: string; questionCount: number; field: string }

export function nextOrder(roadmap: boolean): SQL {
  return roadmap
    ? sql`COALESCE(t.sort_order, 999999) ASC, t.term`
    : sql`t.question_count DESC,
          (SELECT MIN(sf.id) FROM syllabus_items sf WHERE sf.field = s.field) ASC,
          s.id ASC,
          t.id ASC`
}

export function listOrder(roadmap: boolean): SQL {
  return roadmap
    ? sql`COALESCE(t.sort_order, 999999) ASC, t.term`
    : sql`s.middle_no ASC,
          (ug.group_no IS NULL) ASC, ug.group_no ASC, ug.position ASC,
          s.id ASC, t.question_count DESC, t.id ASC`
}

export function listOrderJoin(roadmap: boolean): SQL {
  return roadmap ? sql`` : sql`LEFT JOIN unit_group_topics ug ON ug.topic_id = t.id`
}

export function recommendedOrder(roadmap: boolean): SQL {
  return sql`ORDER BY CASE WHEN ${notUnderstood(roadmap)} THEN 0 ELSE 1 END, ${nextOrder(roadmap)}`
}

export function nextTopics(
  db: Db,
  userId: string,
  opts: { roadmap: boolean; limit: number; exclude?: number },
): Promise<NextTopic[]> {
  return db.all<NextTopic>(sql`
    SELECT t.id AS id, t.term AS term, t.question_count AS questionCount, s.field AS field
      FROM topics t
      JOIN syllabus_items s ON s.id = t.syllabus_item_id
      ${joinStatus(userId, opts.roadmap)}
     WHERE ${notUnderstood(opts.roadmap)} AND t.question_count > 0
       ${opts.exclude === undefined ? sql`` : sql`AND t.id <> ${opts.exclude}`}
     ORDER BY ${nextOrder(opts.roadmap)}
     LIMIT ${opts.limit}
  `)
}
