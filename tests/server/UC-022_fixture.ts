import { spawnSync } from 'node:child_process'
import * as fs from 'node:fs'
import { tmpdir } from 'node:os'
import * as path from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterAll } from 'vitest'

export const ROOT = path.join(fileURLToPath(new URL('.', import.meta.url)), '..', '..')
const GATE = path.join(ROOT, 'scripts', 'check_explanations.py')
const SEED = path.join(ROOT, 'tests', 'fixtures', 'explanations-gate', 'ip')
export const CONTRACT = path.join(ROOT, 'docs/goals/GOAL-10-verify-content-before-delivery/UC-022-check-explanations-at-gate/contract.yaml')
const REGISTRY_FILE = 'src/shared/targets.json'

export type Json = any

export const LIMITS: Json = (() => {
  const text = fs.readFileSync(CONTRACT, 'utf8')
  const op = text.slice(text.indexOf('\n  checkExplanations:'))
  const block = op.slice(op.indexOf('\n        limits:'), op.indexOf('\n    errors:'))
  const out: Record<string, number> = {}
  for (const m of block.matchAll(/^\s+([A-Za-z]+):\s*\{[^}\n]*\bconst:\s*(\d+)/gm)) out[m[1]] = Number(m[2])
  if (Object.keys(out).length === 0) throw new Error('契約の limits を読めない')
  return out
})()

export const DATA = 'data/ip'
export const explanationsFile = (bundle: string, data = DATA) => `${data}/question_explanations/${bundle}.json`
export const bundleFile = (bundle: string, data = DATA) => `${data}/explanation_bundles/${bundle}.json`

export function pastQuestion(exam: string, number: number): { text: string; choices: Record<string, string> } {
  const doc = JSON.parse(fs.readFileSync(path.join(SEED, 'questions', `${exam}.json`), 'utf8'))
  return doc.questions.find((q: Json) => q.number === number)
}

export type Workspace = {
  dir: string
  abs: (rel: string) => string
  write: (rel: string, data: string | object) => void
  readJson: (rel: string) => Json
  remove: (rel: string) => void
  editExplanations: (bundle: string, edit: (xs: Json[]) => void, data?: string) => void
  editBundle: (bundle: string, edit: (doc: Json) => void, data?: string) => void
}

function copyTree(from: string, to: string) {
  fs.mkdirSync(to, { recursive: true })
  for (const name of fs.readdirSync(from)) {
    const src = path.join(from, name)
    const dst = path.join(to, name)
    if (fs.statSync(src).isDirectory()) copyTree(src, dst)
    else fs.copyFileSync(src, dst)
  }
}

const createdWorkspaces: string[] = []
afterAll(() => {
  for (const dir of createdWorkspaces.splice(0)) fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 })
})

export function makeWorkspace(): Workspace {
  const dir = fs.mkdtempSync(path.join(tmpdir(), 'explanations-gate-'))
  createdWorkspaces.push(dir)
  const abs = (rel: string) => path.join(dir, rel)
  const write = (rel: string, data: string | object) => {
    fs.mkdirSync(path.dirname(abs(rel)), { recursive: true })
    fs.writeFileSync(abs(rel), typeof data === 'string' ? data : JSON.stringify(data, null, 2))
  }
  const readJson = (rel: string) => JSON.parse(fs.readFileSync(abs(rel), 'utf8'))
  write(REGISTRY_FILE, fs.readFileSync(path.join(ROOT, REGISTRY_FILE), 'utf8'))
  for (const key of ['ip', 'itc', 'zzz']) copyTree(SEED, abs(`data/${key}`))
  return {
    dir,
    abs,
    write,
    readJson,
    remove: (rel) => fs.rmSync(abs(rel), { recursive: true, force: true }),
    editExplanations: (bundle, edit, data = DATA) => {
      const doc = readJson(explanationsFile(bundle, data))
      edit(doc.explanations)
      write(explanationsFile(bundle, data), doc)
    },
    editBundle: (bundle, edit, data = DATA) => {
      const doc = readJson(bundleFile(bundle, data))
      edit(doc)
      write(bundleFile(bundle, data), doc)
    },
  }
}

export type Run = {
  status: number | null
  stdout: string
  stderr: string
  json: Json
  code: string | undefined
  reason: string
  last: Json
  humanLines: string[]
}

const parse = (text: string): Json => {
  try {
    return JSON.parse(text)
  } catch {
    return undefined
  }
}

export function runGate(ws: Workspace, args: string[]): Run {
  const r = spawnSync('python3', [GATE, ...args], { cwd: ws.dir, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 })
  const lines = r.stdout.split('\n').filter((l) => l.trim() !== '')
  const whole = parse(r.stdout.trim())
  const json = whole !== undefined && whole !== null && typeof whole === 'object' ? whole : lines.length > 0 ? parse(lines[lines.length - 1]) : undefined
  const err = json && typeof json === 'object' ? json.error : undefined
  return {
    status: r.status,
    stdout: r.stdout,
    stderr: r.stderr,
    json,
    code: err && typeof err.code === 'string' ? err.code : undefined,
    reason: err && typeof err.reason === 'string' ? err.reason : '',
    last: lines.length > 0 ? parse(lines[lines.length - 1]) : undefined,
    humanLines: lines.slice(0, -1),
  }
}

export const check = (ws: Workspace, data = DATA, bundles?: string) => runGate(ws, ['--data', data, ...(bundles === undefined ? [] : ['--bundles', bundles])])

export const findingsOf = (list: Json, kind: string): Json[] => (Array.isArray(list) ? list.filter((f: Json) => f && f.kind === kind) : [])
export const findingText = (f: Json) => `${f?.where ?? ''} ${f?.reason ?? ''}`
export const dump = (r: Run) => `status=${r.status}\n${r.stdout}\n${r.stderr}`.slice(0, 4000)
