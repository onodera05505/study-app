import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

export type Json = any

export const ROOT = path.join(fileURLToPath(new URL('.', import.meta.url)), '..', '..')
export const GATE_FIXTURE = path.join(ROOT, 'tests', 'fixtures', 'pm', 'gate', 'ap')
const REGISTRY_FILE = 'src/shared/targets.json'

export const EXAM = '2025r07a'
export const CASE_1 = `${EXAM}-pm01`
export const CASE_2 = `${EXAM}-pm02`
export const CASE_3 = `${EXAM}-pm03`
export const caseFile = (exam: string, number: number) => `pm/cases/${exam}_pm${String(number).padStart(2, '0')}.json`
export const answersFile = (exam: string) => `pm/answers/${exam}.json`
export const reviewsFile = (exam: string) => `pm/reviews/${exam}.json`
export const explanationFile = (caseId: string) => `pm/explanations/${caseId}.json`
export const guideFile = (field: string) => `pm/guides/${field}.json`

export type Finding = { kind: string; where: string; reason: string }
export type Run = { status: number | null; stdout: string; out: string; json: Json | null }

export function lastJsonLine(stdout: string): Json | null {
  try {
    return JSON.parse(stdout.trim())
  } catch {
  }
  const lines = stdout.split('\n').filter((l) => l.trim() !== '')
  for (const line of lines.reverse()) {
    if (!line.trim().startsWith('{')) continue
    try {
      return JSON.parse(line)
    } catch {
      continue
    }
  }
  return null
}

export function layGateFixture(root: string, dataRel: string): void {
  fs.mkdirSync(path.join(root, dataRel), { recursive: true })
  fs.cpSync(GATE_FIXTURE, path.join(root, dataRel), { recursive: true })
}

export function layRegistry(root: string): void {
  fs.mkdirSync(path.join(root, path.dirname(REGISTRY_FILE)), { recursive: true })
  fs.copyFileSync(path.join(ROOT, REGISTRY_FILE), path.join(root, REGISTRY_FILE))
}

export type GateWs = {
  dir: string
  data: string
  abs: (rel: string) => string
  read: (rel: string) => Json
  write: (rel: string, value: unknown) => void
  writeText: (rel: string, text: string) => void
  edit: (rel: string, f: (v: Json) => void) => void
  remove: (rel: string) => void
  exists: (rel: string) => boolean
  tree: () => Record<string, string>
}

const created: string[] = []

export function gateWorkspace(dataRel = 'data/ap', withFixture = true): GateWs {
  const dir = fs.mkdtempSync(path.join(tmpdir(), 'uc049-'))
  created.push(dir)
  layRegistry(dir)
  if (withFixture) layGateFixture(dir, dataRel)
  const abs = (rel: string) => path.join(dir, rel)
  const inData = (rel: string) => abs(path.join(dataRel, rel))
  const writeText = (rel: string, text: string) => {
    fs.mkdirSync(path.dirname(inData(rel)), { recursive: true })
    fs.writeFileSync(inData(rel), text)
  }
  const read = (rel: string) => JSON.parse(fs.readFileSync(inData(rel), 'utf8'))
  const write = (rel: string, value: unknown) => writeText(rel, `${JSON.stringify(value, null, 2)}\n`)
  const tree = () => {
    const out: Record<string, string> = {}
    const walk = (p: string) => {
      if (!fs.existsSync(p)) return
      if (fs.statSync(p).isDirectory()) for (const n of fs.readdirSync(p)) walk(path.join(p, n))
      else out[path.relative(dir, p)] = fs.readFileSync(p, 'utf8')
    }
    walk(abs('data'))
    return out
  }
  return {
    dir,
    data: dataRel,
    abs: inData,
    read,
    write,
    writeText,
    edit: (rel, f) => {
      const v = read(rel)
      f(v)
      write(rel, v)
    },
    remove: (rel) => fs.rmSync(inData(rel), { recursive: true, force: true }),
    exists: (rel) => fs.existsSync(inData(rel)),
    tree,
  }
}

export function cleanGateWorkspaces(): void {
  for (const d of created.splice(0)) fs.rmSync(d, { recursive: true, force: true })
}

function runGate(ws: GateWs, script: string, args: string[]): Run {
  const r = spawnSync('python3', [path.join(ROOT, 'scripts', script), ...args], { cwd: ws.dir, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, timeout: 120_000 })
  const stdout = r.stdout ?? ''
  return { status: r.status, stdout, out: `${stdout}\n${r.stderr ?? ''}`.split(ws.dir).join('<ws>'), json: lastJsonLine(stdout) }
}

export const checkPmCases = (ws: GateWs, args: string[] = ['--data', ws.data]) => runGate(ws, 'check_pm_cases.py', args)
export const checkPmExplanations = (ws: GateWs, args: string[] = ['--data', ws.data]) => runGate(ws, 'check_pm_explanations.py', args)

export const findingsOf = (list: unknown, kind: string): Finding[] => (Array.isArray(list) ? (list as Finding[]).filter((f) => f.kind === kind) : [])
export const textOf = (f: Finding) => `${f.where} ${f.reason}`
const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
export const mentionsId = (f: Finding, id: string) => new RegExp(`${escape(id)}(?![-0-9a-z])`).test(textOf(f))
export const mentionsSymbol = (f: Finding, symbol: string) => new RegExp(`(?<![0-9A-Za-z])${escape(symbol)}(?![0-9A-Za-z])`).test(textOf(f))

export type PmItem = { id: string; label: string; prompt?: string; answer_form?: string; char_limit?: number | null; choices?: Record<string, string>; children?: PmItem[] }

export function leavesOf(items: PmItem[]): PmItem[] {
  return items.flatMap((i) => (i.children && i.children.length > 0 ? leavesOf(i.children) : [i]))
}

export function nodesOf(items: PmItem[]): PmItem[] {
  return items.flatMap((i) => [i, ...nodesOf(i.children ?? [])])
}

export function findItem(items: PmItem[], id: string): PmItem {
  const hit = nodesOf(items).find((i) => i.id === id)
  if (!hit) throw new Error(`仕込み: 設問 ${id} が事例に無い`)
  return hit
}

export function simpleCase(exam: string, number: number, field: string): Json {
  const id = `${exam}-pm${String(number).padStart(2, '0')}`
  return {
    id,
    exam,
    number,
    field,
    title: `問${number}の事例`,
    body: `〔事例の概要〕\n問${number}の事例の本文で、組織の取り組みを述べる。`,
    figures: [],
    items: [{ id: `${id}-s1`, label: '設問1', prompt: `問${number}の取り組みの目的を答えよ。`, answer_form: 'text', char_limit: 20 }],
    modified: false,
  }
}

export function layRound(ws: GateWs, exam: string, numbers: number[], fieldOf: (n: number) => string): void {
  const answers: Record<string, { text: string; alternatives: string[] }> = {}
  for (const n of numbers) {
    const c = simpleCase(exam, n, fieldOf(n))
    ws.write(caseFile(exam, n), c)
    for (const leaf of leavesOf(c.items)) answers[leaf.id] = { text: `問${n}の解答例`, alternatives: [] }
  }
  ws.write(answersFile(exam), { exam, answers })
}
