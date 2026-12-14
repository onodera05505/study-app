import { createHash } from 'node:crypto'
import { rm } from 'node:fs/promises'
import { join } from 'node:path'
import { Unanswerable, type Answer } from './protocol'
import { REPO_ROOT, runTool, shadowRoot, toolErrorCode, unnamedStop, type Shadow, type ToolRun } from './tool'

export const REGISTRY = 'src/shared/targets.json'

export type SyllabusUnit = { no: number; name: string; items: number[] }
export type TopicSeed = { id: number; term: string; item: number; questions?: { exam: string; number: number }[] }
export type Learning = { units: SyllabusUnit[]; topics: TopicSeed[] }

export type PlanGroup = { name: string; description: string; topics: number[] }
export type UnitPlan = {
  unit_no: number
  unit: string
  overview: string
  groups: PlanGroup[]
  owners: { subject: string; owner: number; topics: number[] }[]
  prerequisites?: Record<string, number[]>
}

export function kanjiSource(): (n: number) => string {
  let next = 0x4e00
  return (n: number) => {
    let s = ''
    for (let i = 0; i < n; i++) {
      if (next > 0x9fff) throw new Unanswerable('仕込みの漢字が尽きた')
      s += String.fromCodePoint(next++)
    }
    return s
  }
}

export function chunk(ids: number[], sizes: number[]): number[][] {
  const out: number[][] = []
  let at = 0
  for (const size of sizes) {
    out.push(ids.slice(at, at + size))
    at += size
  }
  if (at !== ids.length) throw new Unanswerable(`仕込みの論点 ${ids.length} 個をまとまり ${sizes.join('+')} に分けきれない`)
  return out
}

export function range(from: number, n: number): number[] {
  return Array.from({ length: n }, (_, i) => from + i)
}

export function planOf(unit: SyllabusUnit, groups: number[][], prerequisites?: Record<string, number[]>): UnitPlan {
  const plan: UnitPlan = {
    unit_no: unit.no,
    unit: unit.name,
    overview: `${unit.name}の全体像の文です。`,
    groups: groups.map((topics, i) => ({ name: `まとまり${i + 1}`, description: `まとまり${i + 1}の説明です。`, topics })),
    owners: [],
  }
  if (prerequisites) plan.prerequisites = prerequisites
  return plan
}

export function planPath(key: string, unitNo: number): string {
  return `data/${key}/unit_plans/${String(unitNo).padStart(2, '0')}.json`
}

const json = (value: unknown) => JSON.stringify(value, null, 2)

export async function writeLearning(shadow: Shadow, key: string, learning: Learning): Promise<void> {
  const unitOfItem = (item: number) => {
    const unit = learning.units.find((u) => u.items.includes(item))
    if (!unit) throw new Unanswerable(`仕込みの小項目 ${item} がどの単元にも無い`)
    return unit
  }
  const field = '分野甲'
  const major = '大項目甲'
  await shadow.write(
    `data/${key}/syllabus.json`,
    json({
      version: '仕込み',
      items: learning.units.flatMap((u) =>
        u.items.map((number) => ({ number, name: `小項目${number}`, field, major_no: 1, major, middle_no: u.no, middle: u.name, terms: [] })),
      ),
    }),
  )
  const exams = [...new Set(learning.topics.flatMap((t) => (t.questions ?? []).map((q) => q.exam)))]
  await shadow.write(
    `data/${key}/topics.json`,
    json({
      topic_count: learning.topics.length,
      question_count: learning.topics.reduce((n, t) => n + (t.questions ?? []).length, 0),
      exams,
      topics: learning.topics.map((t) => ({
        id: t.id,
        term: t.term,
        match_key: `key${t.id}`,
        syllabus_item: t.item,
        syllabus_item_name: `小項目${t.item}`,
        field,
        major,
        middle: unitOfItem(t.item).name,
        is_new: false,
        related_terms: [],
        question_count: (t.questions ?? []).length,
        questions: (t.questions ?? []).map((q) => ({ ...q, confidence: 'high' })),
      })),
    }),
  )
  await shadow.write(`data/${key}/topic_ids.json`, json(Object.fromEntries(learning.topics.map((t) => [`key${t.id}`, t.id]))))
}

export async function writePlan(shadow: Shadow, key: string, plan: UnitPlan): Promise<void> {
  await shadow.write(planPath(key, plan.unit_no), json(plan))
}

export async function writeJson(shadow: Shadow, rel: string, value: unknown): Promise<void> {
  await shadow.write(rel, json(value))
}

export async function removeFile(shadow: Shadow, rel: string): Promise<void> {
  await rm(shadow.path(rel), { recursive: true, force: true })
}

export function contentKeyOf(text: string, choices: Record<string, string>): string {
  return createHash('sha1')
    .update([text, choices['ア'], choices['イ'], choices['ウ'], choices['エ']].join('').replace(/\s/g, ''), 'utf8')
    .digest('hex')
    .slice(0, 16)
}

export async function inShadow<T>(body: (shadow: Shadow) => Promise<T>): Promise<T> {
  const shadow = await shadowRoot({ copy: [REGISTRY] })
  try {
    return await body(shadow)
  } finally {
    await shadow.cleanup()
  }
}

export function runScript(shadow: Shadow, script: string, args: string[]): Promise<ToolRun> {
  return runTool(['python3', join(REPO_ROOT, 'scripts', script), ...args], { cwd: shadow.root, env: process.env, timeoutMs: 60_000 })
}

function parseObject(stdout: string): Record<string, unknown> | null {
  try {
    const value = JSON.parse(stdout.trim()) as unknown
    return value !== null && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : null
  } catch {
    return null
  }
}

export function answerOf(run: ToolRun, okCodes: number[]): Answer {
  const code = toolErrorCode(run.stdout)
  if (code !== null) return { error: code }
  if (okCodes.includes(run.code)) {
    const response = parseObject(run.stdout)
    if (response !== null) return { response }
    if (run.code !== 0) return unnamedStop(run)
    throw new Unanswerable(`道具の標準出力が JSON のオブジェクトでない（終了の状態 ${run.code}）: ${run.stdout.trim().slice(0, 200)}`)
  }
  return unnamedStop(run)
}

export function field(request: Record<string, unknown> | null, name: string): string | undefined {
  const value = request?.[name]
  return typeof value === 'string' ? value : undefined
}

export function keyOf(request: Record<string, unknown> | null): string {
  const data = field(request, 'data')
  const m = data?.match(/^data\/([a-z]+)$/)
  if (!m) throw new Unanswerable(`request の data が契約の形でない: ${JSON.stringify(request)}`)
  return m[1]
}
