import { spawnSync } from 'node:child_process'
import * as fs from 'node:fs'
import { tmpdir } from 'node:os'
import * as path from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterAll } from 'vitest'

export const ROOT = path.join(fileURLToPath(new URL('.', import.meta.url)), '..', '..')
const GATE = path.join(ROOT, 'scripts', 'check_roadmap_bundle.py')
const SEED = path.join(ROOT, 'tests', 'fixtures', 'roadmap-bundle-gate', 'itc')
export const CONTRACT = path.join(ROOT, 'docs/goals/GOAL-10-verify-content-before-delivery/UC-020-check-roadmap-bundle-at-gate/contract.yaml')
const REGISTRY_FILE = 'src/shared/targets.json'
export const REGISTRY: Record<string, any> = JSON.parse(fs.readFileSync(path.join(ROOT, REGISTRY_FILE), 'utf8'))

export type Json = any

export const LIMITS: Json = (() => {
  const r = spawnSync(
    'python3',
    [
      '-c',
      'import json,sys,yaml; p=yaml.safe_load(open(sys.argv[1], encoding="utf-8"))["operations"]["checkRoadmapBundle"]["response"]["properties"]["limits"]["properties"]\n' +
        'def v(x):\n  return x["const"] if "const" in x else {k: y["const"] for k, y in x["properties"].items()}\n' +
        'print(json.dumps({k: v(x) for k, x in p.items()}, ensure_ascii=False))',
      CONTRACT,
    ],
    { encoding: 'utf8' },
  )
  return JSON.parse(r.stdout)
})()

export const KEY = 'itc'
export const DATA = `data/${KEY}`
export const BUNDLE = 'bundle_01'
export const materialsFile = (data = DATA, bundle = BUNDLE) => `${data}/materials/${bundle}.json`
export const questionsFile = (data = DATA, bundle = BUNDLE) => `${data}/roadmap_questions/${bundle}.json`
export const assignmentFile = (data = DATA, bundle = BUNDLE) => `${data}/material_bundles/${bundle}.json`
export const roadmapFile = (data = DATA) => `${data}/roadmap.json`

export const TERMS: Record<number, string> = { 1: '課題の見極め', 2: '工程の区切り', 3: '提案の組み立て', 4: '面接での語り方' }
export const SOURCE_NAME = '仕事の進め方の手引き'

export type Workspace = {
  dir: string
  abs: (rel: string) => string
  write: (rel: string, data: string | object) => void
  readJson: (rel: string) => Json
  remove: (rel: string) => void
  editMaterials: (edit: (materials: Json[]) => void, data?: string) => void
  editQuestions: (edit: (questions: Json[]) => void, data?: string) => void
  snapshot: () => Record<string, string>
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
  const dir = fs.mkdtempSync(path.join(tmpdir(), 'roadmap-bundle-gate-'))
  createdWorkspaces.push(dir)
  const abs = (rel: string) => path.join(dir, rel)
  const write = (rel: string, data: string | object) => {
    fs.mkdirSync(path.dirname(abs(rel)), { recursive: true })
    fs.writeFileSync(abs(rel), typeof data === 'string' ? data : JSON.stringify(data, null, 2))
  }
  const readJson = (rel: string) => JSON.parse(fs.readFileSync(abs(rel), 'utf8'))
  const files = (base: string): string[] => {
    const out: string[] = []
    const walk = (p: string) => {
      if (fs.statSync(p).isDirectory()) for (const n of fs.readdirSync(p)) walk(path.join(p, n))
      else out.push(path.relative(base, p))
    }
    walk(base)
    return out.sort()
  }
  write(REGISTRY_FILE, fs.readFileSync(path.join(ROOT, REGISTRY_FILE), 'utf8'))
  for (const key of ['itc', 'msg', 'ip', 'zzz']) copyTree(SEED, abs(`data/${key}`))
  const msgUsage = REGISTRY.msg.roadmapSpec.usageSection as string
  const msgMaterials = readJson(materialsFile('data/msg'))
  for (const m of msgMaterials.materials) m.detail = m.detail.replace('### 面接で話すなら', `### ${msgUsage}`)
  write(materialsFile('data/msg'), msgMaterials)
  const ws: Workspace = {
    dir,
    abs,
    write,
    readJson,
    remove: (rel) => fs.rmSync(abs(rel), { recursive: true, force: true }),
    editMaterials: (edit, data = DATA) => {
      const doc = readJson(materialsFile(data))
      edit(doc.materials)
      write(materialsFile(data), doc)
    },
    editQuestions: (edit, data = DATA) => {
      const doc = readJson(questionsFile(data))
      edit(doc.questions)
      write(questionsFile(data), doc)
    },
    snapshot: () => Object.fromEntries(files(dir).map((f) => [f, fs.readFileSync(path.join(dir, f), 'utf8')])),
  }
  return ws
}

export type Run = {
  status: number | null
  stdout: string
  stderr: string
  machine: Json
  humanLines: string[]
  code: string | undefined
  reason: string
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
  const last = lines.length > 0 ? parse(lines[lines.length - 1]) : undefined
  const whole = parse(r.stdout.trim())
  const err = (whole && typeof whole === 'object' && whole.error) || (last && typeof last === 'object' && last.error)
  return {
    status: r.status,
    stdout: r.stdout,
    stderr: r.stderr,
    machine: last,
    humanLines: lines.slice(0, -1),
    code: err && typeof err.code === 'string' ? err.code : undefined,
    reason: err && typeof err.reason === 'string' ? err.reason : '',
  }
}

export const check = (ws: Workspace, data = DATA, bundle = BUNDLE) => runGate(ws, ['--data', data, '--bundle', bundle])

export const findingsOf = (list: Json, kind: string): Json[] => (Array.isArray(list) ? list.filter((f: Json) => f && f.kind === kind) : [])
export const findingText = (f: Json) => `${f?.where ?? ''} ${f?.reason ?? ''}`
export const dump = (r: Run) => `status=${r.status}\n${r.stdout}\n${r.stderr}`.slice(0, 4000)
