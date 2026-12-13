import { sql } from 'drizzle-orm'
import type { RoadmapSpec } from '../../shared/exam'
import type { Db } from './db'

export type TopicRound = {
  id: number
  sortOrder: number | null
  round: string | null
  roundLabel: string | null
}

export function orderedRounds(rows: TopicRound[], spec: RoadmapSpec | undefined): Map<string, { day: number; label: string | null }> {
  const first = new Map<string, { at: number; label: string | null }>()
  for (const r of rows) {
    if (!r.round || r.round === spec?.extraRoundId) continue
    const at = r.sortOrder ?? Number.POSITIVE_INFINITY
    const cur = first.get(r.round)
    if (!cur || at < cur.at) first.set(r.round, { at, label: cur?.label ?? r.roundLabel })
  }
  const out = new Map<string, { day: number; label: string | null }>()
  ;[...first.entries()]
    .sort((a, b) => a[1].at - b[1].at)
    .forEach(([round, v], i) => out.set(round, { day: i + 1, label: v.label }))
  return out
}

export async function allTopicRounds(db: Db): Promise<TopicRound[]> {
  return db.all<TopicRound>(sql`
    SELECT t.id AS id, t.sort_order AS sortOrder, t.round AS round, t.round_label AS roundLabel
      FROM topics t
  `)
}
