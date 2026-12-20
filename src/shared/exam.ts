import targets from './targets.json'

type Portal = { url: string; name: string }

const registry = targets as unknown as { _portal: Portal }

export const portal: Portal = registry._portal

export type ExamKey = string

export type ExamConfig = {
  key: ExamKey
  brand: string
  title: string
  kind: string
  mockSize: number
  mockMinutes: number
  practiceSize: number
  fieldThreshold: boolean
  passRule: string
  fieldRatio: Record<string, number>
  fields: string[]
  roadmap: boolean
  words: { question: string; questions: string; mock: string; nextUp: string }
  roadmapSpec?: RoadmapSpec
  pm?: PmSection
}

export type PmField = { code: string; name: string; required: boolean }

export type PmSection = { examName: string; fields: PmField[] }

export type RoadmapTier = { level: number; label: string }

export type RoadmapSpec = {
  loginLead?: string
  perDay?: number
  extraField?: string
  extraRoundId?: string
  extraRoundLabel?: string
  roundLabel?: string
  targetName?: string
  roundHeading?: string
  roundCheck?: string
  roundCount?: string
  perRoundCount?: string
  tiers?: RoadmapTier[]
}

const fill = (template: string | undefined, values: Record<string, string | number>): string =>
  (template ?? '').replace(/\{(\w+)\}/g, (m, k: string) => (k in values ? String(values[k]) : m))

export function roundHeadingOf(spec: RoadmapSpec | undefined, day: number, label: string | null): string {
  return fill(spec?.roundHeading, { day, label: label ?? '' }).trim()
}

export function roundScopeNameOf(spec: RoadmapSpec | undefined, round: { extra: boolean; day: number; label: string | null }): string {
  const head = round.extra ? (spec?.extraRoundLabel ?? '') : roundHeadingOf(spec, round.day, round.label)
  return `${head} ${spec?.roundCheck ?? ''}`.trim()
}

export function roundCountOf(spec: RoadmapSpec | undefined, n: number): string {
  const count = fill(spec?.roundCount, { n })
  return spec?.perRoundCount ? `${fill(spec.perRoundCount, { perDay: spec.perDay ?? '' })}、${count}` : count
}

export function tierLabelOf(spec: RoadmapSpec | undefined, tier: number | null | undefined): string | null {
  if (tier == null) return null
  return spec?.tiers?.find((t) => t.level === tier)?.label ?? null
}

type Raw = Omit<ExamConfig, 'key'> & { examName: string; questionsPerRound: number; exemptRounds: string[] }

export const EXAMS: Record<string, ExamConfig> = Object.fromEntries(
  Object.entries(targets as Record<string, unknown>)
    .filter(([k]) => !k.startsWith('_'))
    .map(([k, v]) => {
      const r = v as Raw
      return [k, {
        key: k, brand: r.brand, title: r.title, kind: r.kind, mockSize: r.mockSize, mockMinutes: r.mockMinutes, practiceSize: r.practiceSize,
        fieldThreshold: r.fieldThreshold, passRule: r.passRule, fieldRatio: r.fieldRatio, fields: r.fields,
        roadmap: r.roadmap, words: r.words, roadmapSpec: (v as { roadmapSpec?: RoadmapSpec }).roadmapSpec,
        pm: (v as { pm?: PmSection }).pm,
      } satisfies ExamConfig]
    }),
)

export function resolveExam(key: string | undefined): ExamConfig | null {
  return key !== undefined && Object.hasOwn(EXAMS, key) ? EXAMS[key] : null
}

export function examOf(key: string | undefined): ExamConfig {
  const exam = resolveExam(key)
  if (!exam) throw new Error(`学びの key「${key ?? ''}」は登録簿にありません`)
  return exam
}
