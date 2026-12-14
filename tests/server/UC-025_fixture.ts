import { spawnSync } from 'node:child_process'
import * as fs from 'node:fs'
import { tmpdir } from 'node:os'
import * as path from 'node:path'
import { fileURLToPath } from 'node:url'

export const ROOT = path.join(fileURLToPath(new URL('.', import.meta.url)), '..', '..')
const GATE = path.join(ROOT, 'scripts', 'check_material_style.py')
export const CONTRACT = path.join(ROOT, 'docs/goals/GOAL-10-verify-content-before-delivery/UC-025-check-rewritten-materials-style/contract.yaml')
const REGISTRY_FILE = 'src/shared/targets.json'
export const REGISTRY: Record<string, any> = JSON.parse(fs.readFileSync(path.join(ROOT, REGISTRY_FILE), 'utf8'))

export type Json = any

export const LIMITS: Record<string, unknown> = (() => {
  const r = spawnSync(
    'python3',
    ['-c', 'import json,sys,yaml; p=yaml.safe_load(open(sys.argv[1], encoding="utf-8"))["schemas"]["Limits"]["properties"]; print(json.dumps({k: v["const"] for k, v in p.items()}, ensure_ascii=False))', CONTRACT],
    { encoding: 'utf8' },
  )
  return JSON.parse(r.stdout)
})()
export const EXAM_PHRASES = LIMITS.examPhrases as string[]
export const SAME_TOPIC = LIMITS.sameTopicMatchLength as number
export const SAME_UNIT = LIMITS.sameUnitMatchLength as number
export const FIGURES_MAX = LIMITS.explanationFiguresMax as number

export const REWRITTEN_FROM: number = (() => {
  const r = spawnSync('python3', ['-c', 'import json,sys; sys.path.insert(0, sys.argv[1]); import material_generations as g; print(json.dumps(g.REWRITTEN_FROM))', path.join(ROOT, 'scripts')], { encoding: 'utf8' })
  return JSON.parse(r.stdout)
})()
export const GEN = (n: number) => (n === 1 ? 'materials' : `materials_v${n}`)

export type Material = { topic_id: number; term: string; explanation: string; detail: string }
export type Figure = { id: number; type: string; caption: string; after: string; [k: string]: unknown }
export type Group = { name: string; description: string; topics: number[] }
export type Owner = { subject: string; owner: number; topics: number[] }
export type Plan = { unit_no: number; unit: string; overview: string; groups: Group[]; owners: Owner[]; prerequisites?: Record<string, number[]> }

export type Model = {
  key: string
  dir: string
  v4: Record<string, Material[]>
  previous: Material[]
  previousDir: string
  older: Record<string, Material[]>
  figures: Record<number, Figure[]>
  plans: Record<number, Plan>
  topics: { id: number; term: string; syllabus_item: number }[]
  rawV4: Record<string, string>
}

export type Run = { status: number | null; stdout: string; stderr: string; json: Json }

export type Workspace = {
  dir: string
  fresh: (n: number) => string
  write: (rel: string, data: string | object) => void
  read: (rel: string) => string
  exists: (rel: string) => boolean
  remove: (rel: string) => void
  snapshotTree: () => Record<string, string>
  model: Model
  materialize: () => void
  gate: (req?: { data?: string; dir?: string | null }) => Run
  gateArgs: (args: string[]) => Run
}

export const UNIT_TOPICS: Record<number, number[]> = { 1: [311, 312, 313, 314, 315, 316], 2: [321, 322, 323], 3: [331, 332, 333] }
export const unitOf = (topicId: number) => Number(Object.entries(UNIT_TOPICS).find(([, ts]) => ts.includes(topicId))![0])
export const DETAIL_HEADING = (m: Material) => m.detail.split('\n')[0]

export function makeWorkspace(): Workspace {
  const dir = fs.mkdtempSync(path.join(tmpdir(), 'uc025-'))
  let next = 0x4e00
  const fresh = (n: number) => {
    let s = ''
    for (let i = 0; i < n; i++) {
      if (next > 0x9fff) throw new Error('仕込みの漢字が尽きた')
      s += String.fromCodePoint(next++)
    }
    return s
  }
  const abs = (rel: string) => path.join(dir, rel)
  const write = (rel: string, data: string | object) => {
    fs.mkdirSync(path.dirname(abs(rel)), { recursive: true })
    fs.writeFileSync(abs(rel), typeof data === 'string' ? data : JSON.stringify(data, null, 2))
  }
  const files = (): string[] => {
    const out: string[] = []
    const walk = (p: string) => {
      if (fs.statSync(p).isDirectory()) for (const name of fs.readdirSync(p)) walk(path.join(p, name))
      else out.push(path.relative(dir, p))
    }
    walk(dir)
    return out.sort()
  }

  const terms: Record<number, string> = {}
  const allTopics = Object.values(UNIT_TOPICS).flat()
  for (const t of allTopics) terms[t] = fresh(3)
  const material = (t: number): Material => ({
    topic_id: t,
    term: terms[t],
    explanation: `**${terms[t]}**とは、${fresh(12)}です。\n- **キーワード**: ${fresh(3)}\n\n- ${fresh(14)}です。`,
    detail: `### ${fresh(6)}\n${fresh(24)}です。\n### 混同しやすい用語\n- **${fresh(3)}** — ${fresh(12)}です。`,
  })
  const v4Of = (ts: number[]) => ts.map(material)
  const v4 = { '01-1': v4Of([311, 312, 313]), '01-2': v4Of([314, 315, 316]), '02-1': v4Of([321, 322, 323]) }
  const rewritten = Object.values(v4).flat()
  const previous = rewritten.map((m) => ({ ...m, explanation: `**${m.term}**とは、${fresh(12)}です。`, detail: `### ${fresh(6)}\n${fresh(24)}です。` }))
  const figures: Record<number, Figure[]> = {}
  for (const m of rewritten) {
    figures[m.topic_id] = [
      { id: 1, type: 'blocks', caption: `${fresh(14)}を表します。`, after: 'explanation', nodes: [], edges: [] },
      { id: 2, type: 'blocks', caption: `${fresh(14)}を表します。`, after: DETAIL_HEADING(m), nodes: [], edges: [] },
    ]
  }
  const plans: Record<number, Plan> = {
    1: {
      unit_no: 1,
      unit: '単元一',
      overview: `${fresh(20)}を学びます。`,
      groups: [
        { name: 'まとまり甲', description: `${fresh(10)}です。`, topics: [311, 312, 313] },
        { name: 'まとまり乙', description: `${fresh(10)}です。`, topics: [314, 315, 316] },
      ],
      owners: [],
    },
    2: {
      unit_no: 2,
      unit: '単元二',
      overview: `${fresh(20)}を学びます。`,
      groups: [{ name: 'まとまり丙', description: `${fresh(10)}です。`, topics: [321, 322, 323] }],
      owners: [],
    },
  }
  const topics = allTopics.map((t) => ({ id: t, term: terms[t], syllabus_item: unitOf(t) }))
  const model: Model = { key: 'ip', dir: GEN(REWRITTEN_FROM), v4, previous, previousDir: GEN(REWRITTEN_FROM - 1), older: {}, figures, plans, topics, rawV4: {} }

  const materialize = () => {
    const base = `data/${model.key}`
    fs.rmSync(abs(base), { recursive: true, force: true })
    write(REGISTRY_FILE, fs.readFileSync(path.join(ROOT, REGISTRY_FILE), 'utf8'))
    const middles = ['単元一', '単元二', '単元三']
    write(`${base}/syllabus.json`, {
      version: '仕込み',
      source: '仕込み',
      item_count: 3,
      term_count: 0,
      items: middles.map((middle, i) => ({ number: i + 1, name: `小項目${middle}`, field: '分野甲', major_no: 1, major: '大分類甲', middle_no: i + 1, middle, terms: [] })),
    })
    write(`${base}/topics.json`, {
      topic_count: model.topics.length,
      question_count: 0,
      exams: [],
      topics: model.topics.map((t) => ({
        ...t,
        match_key: t.term,
        syllabus_item_name: `小項目${middles[t.syllabus_item - 1] ?? ''}`,
        field: '分野甲',
        major: '大分類甲',
        middle: middles[t.syllabus_item - 1] ?? '',
        is_new: false,
        related_terms: [],
        question_count: 1,
      })),
    })
    for (const [no, plan] of Object.entries(model.plans)) write(`${base}/unit_plans/${String(no).padStart(2, '0')}.json`, plan)
    if (model.previous.length > 0) write(`${base}/${model.previousDir}/expl_01.json`, { bundle: 'expl_01', materials: model.previous })
    for (const [d, materials] of Object.entries(model.older)) write(`${base}/${d}/bundle_01.json`, { bundle: 1, materials })
    for (const [bundle, materials] of Object.entries(model.v4)) write(`${base}/${model.dir}/${bundle}.json`, { bundle, materials })
    for (const [name, raw] of Object.entries(model.rawV4)) write(`${base}/${model.dir}/${name}.json`, raw)
    for (const [t, figs] of Object.entries(model.figures)) {
      const term = model.topics.find((x) => x.id === Number(t))?.term ?? '論点'
      write(`${base}/material_figures/${t}.json`, { topic_id: Number(t), term, figures: figs })
    }
  }

  const gate = (req: { data?: string; dir?: string | null } = {}): Run => {
    const args = ['--data', req.data ?? `data/${model.key}`]
    const d = req.dir === undefined ? model.dir : req.dir
    if (d !== null) args.push('--dir', d)
    return gateArgs(args)
  }
  const gateArgs = (args: string[]): Run => {
    const r = spawnSync('python3', [GATE, ...args], { cwd: dir, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 })
    return { status: r.status, stdout: r.stdout, stderr: r.stderr, json: parseJson(r.stdout) }
  }

  return {
    dir,
    fresh,
    write,
    read: (rel) => fs.readFileSync(abs(rel), 'utf8'),
    exists: (rel) => fs.existsSync(abs(rel)),
    remove: (rel) => fs.rmSync(abs(rel), { recursive: true, force: true }),
    snapshotTree: () => Object.fromEntries(files().map((f) => [f, fs.readFileSync(abs(f), 'utf8')])),
    model,
    materialize,
    gate,
    gateArgs,
  }
}

function parseJson(stdout: string): Json {
  const tryParse = (s: string) => {
    try {
      return JSON.parse(s)
    } catch {
      return undefined
    }
  }
  const whole = tryParse(stdout.trim())
  if (whole !== undefined) return whole
  const lines = stdout.split('\n').map((l) => l.trim()).filter((l) => l.length > 0)
  return lines.length > 0 ? tryParse(lines[lines.length - 1]) : undefined
}

export function v4Material(ws: Workspace, topicId: number): Material {
  for (const ms of Object.values(ws.model.v4)) {
    const m = ms.find((x) => x.topic_id === topicId)
    if (m) return m
  }
  throw new Error(`書き直した世代に論点 ${topicId} が無い`)
}
export function previousMaterial(ws: Workspace, topicId: number): Material {
  const m = ws.model.previous.find((x) => x.topic_id === topicId)
  if (!m) throw new Error(`前の世代に論点 ${topicId} が無い`)
  return m
}

export const names = (f: Json, id: number | string) => new RegExp(`(^|[^0-9])${id}([^0-9]|$)`).test(`${f.where} ${f.reason}`)
export const namesUnit = (f: Json, unitNo: number) => new RegExp(`(^|[^0-9])0*${unitNo}([^0-9]|$)`).test(`${f.where} ${f.reason}`)
export const ofKind = (list: Json[] | undefined, kind: string) => (list ?? []).filter((f) => f.kind === kind)
