import { existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'
import { redact, removeShadows, runTool, shadow39, type Run, type Shadow39 } from './UC-039_fixture.local'

export { removeShadows }

export type Json = Record<string, any>
export type Material = { topic_id: number; term?: string; explanation?: string; detail?: string; [k: string]: unknown }
export type Finding = { kind: string; where: string; reason: string }
export type GateResult = { exitCode: number; topics: number; missingTopics: number[]; stops: Finding[]; warnings: Finding[]; limits: Json }

export const DATA = 'w/data/ip'
export const PUBLIC = 'w/public'

export const TOPICS = [
  { id: 1, term: '記憶装置' },
  { id: 2, term: '演算装置' },
  { id: 3, term: '制御装置' },
]

export const QUESTION_TEXT = 'コンピュータの五大装置のうち、プログラムの命令を解読して各装置に指示を出す装置として、最も適切なものはどれか。'

export function goodMaterial(id: number, term = TOPICS.find((t) => t.id === id)?.term ?? `論点${id}`): Material {
  return {
    topic_id: id,
    term,
    explanation: `**${term}**とは、データを扱う装置の一つです。\n**キーワード**：装置・働き`,
    detail: `### しくみ\n${term}は、決められた手順で働きます。\n\n- 入力を受け取ります\n- 結果を渡します`,
  }
}

export type Learning = {
  s: Shadow39
  put: (rel: string, value: unknown) => void
  remove: (rel: string) => void
  materials: (generation: string, file: string, list: Material[]) => void
}

export function makeLearning(name: string, opts: { materials?: boolean } = {}): Learning {
  const s = shadow39(`uc018-${name}`)
  const write = (rel: string, value: unknown) => {
    const at = s.path(rel)
    mkdirSync(dirname(at), { recursive: true })
    rmSync(at, { force: true })
    writeFileSync(at, typeof value === 'string' ? value : JSON.stringify(value, null, 2))
  }
  const put = (rel: string, value: unknown) => write(`${DATA}/${rel}`, value)
  put('topics.json', { topics: TOPICS.map((t) => ({ ...t, question_count: 1 })) })
  put('questions/2024r06.json', { exam: '2024r06', questions: [{ number: 1, text: QUESTION_TEXT, choices: { ア: 'a', イ: 'b', ウ: 'c', エ: 'd' } }] })
  mkdirSync(s.path(`${PUBLIC}/figures/materials/ip`), { recursive: true })
  const materials = (generation: string, file: string, list: Material[]) => put(`${generation}/${file}`, { materials: list })
  if (opts.materials !== false) materials('materials_v3', '01-1.json', TOPICS.map((t) => goodMaterial(t.id)))
  return { s, put, remove: (rel) => rmSync(s.path(`${DATA}/${rel}`), { recursive: true, force: true }), materials }
}

export type GateRun = Run & { result: GateResult | null; lines: string[]; refusal: Json | undefined }

const lastJson = (text: string): Json | null => {
  const lines = text.split('\n').filter((l) => l.trim() !== '')
  try {
    return lines.length ? (JSON.parse(lines[lines.length - 1]) as Json) : null
  } catch {
    return null
  }
}

export async function gate(l: Learning, args?: string[]): Promise<GateRun> {
  const r = await runTool(l.s, 'check_materials.py', args ?? ['--data', DATA, '--public', PUBLIC])
  const lines = r.out.split('\n').filter((x) => x.trim() !== '')
  const jsonLines = lines.filter((x) => x.trim().startsWith('{'))
  const last = jsonLines.length ? lastJson(jsonLines[jsonLines.length - 1]) : null
  const result = last && typeof last.exitCode === 'number' ? (last as GateResult) : null
  const refusal = last && last.error && typeof last.error === 'object' ? (last.error as Json) : undefined
  return { ...r, result, lines, refusal }
}

export const outOf = (r: Run) => `終了 ${r.code}\n${redact(r.out)}`
export const kinds = (fs: Finding[] | undefined) => (fs ?? []).map((f) => f.kind)
export const findings = (fs: Finding[] | undefined, kind: string, needle?: string) =>
  (fs ?? []).filter((f) => f.kind === kind && (needle === undefined || `${f.where} ${f.reason}`.includes(needle)))
export const exists = (l: Learning, rel: string) => existsSync(l.s.path(rel))
