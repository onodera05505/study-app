import { readdir, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { defineHandler, Unanswerable, type ExampleLine, type Operation } from '../kit/protocol'
import { inPlace, makePlace, NOT_A_FIGURE, type Place } from '../kit/ta'
import { REPO_ROOT, runTool, toolAnswer } from '../kit/tool'

type Json = any

const ENG = 'data/eng'

async function engWorld(place: Place, ids: number[]): Promise<{ units: Json[]; questions: Json[] }> {
  const read = async (rel: string) => JSON.parse(await readFile(join(REPO_ROOT, rel), 'utf8'))
  const keep = new Set(ids)

  const roadmap = await read(`${ENG}/roadmap.json`)
  const units = (roadmap.units as Json[]).filter((u) => keep.has(u.topic_id))
  await place.writeJson(`${ENG}/roadmap.json`, { ...roadmap, units })

  const questions: Json[] = []
  for (const name of (await readdir(join(REPO_ROOT, ENG, 'roadmap_questions'))).filter((n) => n.endsWith('.json')).sort()) {
    const bundle = await read(`${ENG}/roadmap_questions/${name}`)
    questions.push(...(bundle.questions as Json[]).filter((q) => keep.has(q.topic_id)))
  }
  await place.writeJson(`${ENG}/roadmap_questions/bundle_01.json`, { bundle: 1, questions })

  const delivered = await read(`${ENG}/materials_v3/roadmap.json`)
  const materials = (delivered.materials as Json[]).filter((m) => keep.has(m.topic_id))
  await place.writeJson(`${ENG}/materials_v3/roadmap.json`, { ...delivered, materials })

  const explain = await read(`${ENG}/explain_terms.json`)
  const terms = new Set(units.map((u) => u.term))
  await place.writeJson(`${ENG}/explain_terms.json`, { ...explain, terms: (explain.terms as Json[]).filter((t) => terms.has(t.term)) })

  for (const m of materials) {
    for (const [, sub] of `${m.explanation}\n${m.detail}`.matchAll(/\(\/figures\/materials\/eng\/([^)\s]+)\)/g)) {
      await place.copyFromRepo(`public/figures/materials/eng/${sub}`)
    }
  }
  return { units, questions }
}

async function writeSnapshot(place: Place, cycle: number, world: { units: Json[]; questions: Json[] }) {
  const fieldOf = new Map(world.units.map((u) => [u.topic_id, u.field]))
  await place.writeJson(`${ENG}/eval/pack_cycle_${cycle}.json`, {
    cycle,
    units: world.units.map((u) => ({ order: u.order, topic_id: u.topic_id, term: u.term, field: u.field })),
    questions: world.questions.map((q) => ({ qid: q.qid, topic_id: q.topic_id, tests_goal: q.tests_goal, field: fieldOf.get(q.topic_id), answer: q.answer })),
  })
}

async function copyFixtureOf(place: Place, line: ExampleLine) {
  const data = String(line.request?.data ?? '')
  const m = /^(tests\/fixtures\/learner-pack\/[a-z0-9-]+)\//.exec(data)
  if (m) await place.copyFromRepo(m[1])
}

async function copyRepoAnswers(place: Place, line: ExampleLine) {
  const answers = line.request?.answers
  if (typeof answers === 'string' && answers.startsWith(`${ENG}/eval/`)) await place.copyFromRepo(answers)
}

const BROKEN_JSON = '{ "cycle": \n'

const PACK: Record<string, (place: Place) => Promise<void>> = {
  ok: async (p) => void (await engWorld(p, [1])),
  badArguments: async (p) => void (await engWorld(p, [1])),
  notRoadmap: async () => {},
  outInsideData: async (p) => void (await engWorld(p, [1])),
  outInsideOtherLearning: async (p) => void (await engWorld(p, [1])),
  outNotEmpty: async (p) => {
    await engWorld(p, [1])
    await p.write('docs/memo.txt', '既にある中身\n')
  },
  sameCycle: async (p) => {
    await engWorld(p, [1])
    await p.copyFromRepo(`${ENG}/eval/cycle_6.json`)
  },
  questionsMissing: async () => {},
  questionsUnreadable: async () => {},
  explainTermsUnreadable: async () => {},
  roadmapRowBroken: async () => {},
  materialsUnreadable: async () => {},
  bodyMissing: async () => {},
  figureMissing: async () => {},
  figureNameCollision: async () => {},
  figureNotWellFormed: async () => {},
  figureNotDrawable: async () => {},
  abbreviatedArgument: async (p) => void (await engWorld(p, [1])),
  figureLineMalformed: async () => {},
  bodyMissingBeforeFigureLineMalformed: async () => {},
  figureLineMalformedBeforeFigureMissing: async () => {},
  badArgumentsBeforeNotRoadmap: async () => {},
  notRoadmapBeforeOutInside: async () => {},
  outInsideBeforeSameCycle: async (p) => {
    await engWorld(p, [1])
    await p.copyFromRepo(`${ENG}/eval/cycle_6.json`)
  },
}

const ANSWERS_C8 = {
  answers: { 't1-1': 'イ', 't1-2': 'イ', 't2-1': 'イ', 't2-2': 'ア' },
  units: [{ topic_id: 1, understood: 3 }, { topic_id: 2, minutes: 4 }],
}
const ANSWERS_C9 = {
  answers: { 't1-1': 'ウ', 't1-2': 'イ', 't2-1': 'エ', 't2-2': 'ア' },
  units: [{ topic_id: 1, understood: 3 }, { topic_id: 2, understood: 3 }],
}
const ANSWERS_C10 = {
  answers: { 't1-1': 'ウ', 't1-2': 'ウ', 't2-1': 'ウ', 't2-2': 'ア' },
  units: [{ topic_id: 1, understood: 3 }, { topic_id: 2, understood: 3 }],
}
const ANSWERS_C11 = { answers: {}, units: [{ understood: 3 }, { topic_id: '17' }, { topic_id: 999 }, { topic_id: 2, understood: 5 }] }
const ANSWERS_C14 = { answers: { 't1-1': 'イ', 't1-2': 'オ', 't2-1': 'イ', 't2-2': 'ア' }, units: [] }

const EXPLAIN_C8 = { grades: { 'コンピュータの 5 つの働き': 2, CPU: 1 } }

const graded =
  (cycle: number, answers: Json | null, extra: (p: Place) => Promise<void> = async () => {}) =>
  async (p: Place, line: ExampleLine) => {
    const world = await engWorld(p, [1, 2])
    await writeSnapshot(p, cycle, world)
    if (answers !== null) await p.writeJson(String(line.request?.answers), answers)
    await extra(p)
  }

const GRADE: Record<string, (place: Place, line: ExampleLine) => Promise<void>> = {
  ok: graded(8, ANSWERS_C8),
  okWithExplain: graded(8, ANSWERS_C8, (p) => p.writeJson('../learner_packs/eng_c8/explain_grade.json', EXPLAIN_C8)),
  shiftSuspect: graded(9, ANSWERS_C9),
  notShiftSuspect: graded(10, ANSWERS_C10),
  badArguments: async (p) => void (await engWorld(p, [1, 2])),
  previousResultUnreadable: graded(15, ANSWERS_C8, (p) => p.write(`${ENG}/eval/cycle_14.json`, BROKEN_JSON)),
  notRoadmap: async () => {},
  questionsMissing: async () => {},
  questionsUnreadable: async () => {},
  noSnapshot: async (p) => void (await engWorld(p, [1, 2])),
  snapshotUnreadable: async (p, line) => {
    await engWorld(p, [1, 2])
    await p.write(`${ENG}/eval/pack_cycle_12.json`, BROKEN_JSON)
    await p.writeJson(String(line.request?.answers), ANSWERS_C8)
  },
  resultExists: graded(8, ANSWERS_C8, (p) => p.copyFromRepo(`${ENG}/eval/cycle_8.json`)),
  answersMissing: graded(13, null),
  answerOutOfChoices: graded(14, ANSWERS_C14),
  selfReportRows: graded(11, ANSWERS_C11),
  notRoadmapBeforeNoSnapshot: async () => {},
  noSnapshotBeforeResultExists: async (p) => {
    await engWorld(p, [1, 2])
    await p.copyFromRepo(`${ENG}/eval/cycle_6.json`)
  },
}

const RENDER: Record<string, (place: Place) => Promise<void>> = {
  ok: (p) => p.copyFromRepo('data/itc/roadmap.json'),
  okChapter: async (p) => void (await engWorld(p, [1, 2])),
  placeholderUnfilled: async () => {},
  badArguments: async () => {},
  unknownLearning: async () => {},
  notRoadmap: async () => {},
  badArgumentsBeforeNotRoadmap: async () => {},
}

function entry(script: string, table: Record<string, (place: Place, line: ExampleLine) => Promise<void>>): Operation {
  return (line) => {
    const prepare = table[line.case]
    if (!prepare) throw new Unanswerable(`${line.operation}.${line.case}: 前提を決められない例の名前`)
    return inPlace(line, script, async (place) => {
      await copyFixtureOf(place, line)
      await copyRepoAnswers(place, line)
      await prepare(place, line)
    })
  }
}

const DRAWABLE_SVG = '<svg xmlns="http://www.w3.org/2000/svg" width="40" height="20"><rect width="40" height="20" fill="#3366cc"/></svg>\n'

const renderSvgPng: Operation = async (line) => {
  const figures = (line.request?.figures ?? []) as Array<{ src: string; dst: string }>
  const body = line.case === 'ok' ? DRAWABLE_SVG : line.case === 'notSvg' ? NOT_A_FIGURE : null
  if (body === null) throw new Unanswerable(`UC-019 renderSvgPng の例 ${line.case} の前提を知らない`)
  const place = await makePlace()
  try {
    for (const f of figures) await place.write(f.src, body)
    const args = line.request?.timeout === undefined ? [] : [String(line.request.timeout)]
    const run = await runTool(['node', join(REPO_ROOT, 'scripts', 'render_svg_png.mjs'), ...args], {
      cwd: place.dir,
      env: process.env,
      input: JSON.stringify(figures),
      timeoutMs: 180_000,
    })
    return toolAnswer(run, (r) => {
      try {
        const value = JSON.parse(r.stdout.trim()) as unknown
        if (value !== null && typeof value === 'object' && !Array.isArray(value)) return value as Record<string, unknown>
      } catch {
      }
      throw new Unanswerable(`道具が終了の状態 0 で JSON 1 つの応答を出さなかった: ${r.stdout.trim().slice(0, 200)}`)
    })
  } finally {
    await place.shadow.cleanup()
  }
}

export default defineHandler({
  uc: 'UC-019',
  parallel: true,
  operations: {
    buildLearnerPack: entry('build_learner_pack.py', PACK),
    gradeLearnerAnswers: entry('grade_learner.py', GRADE),
    renderLearnerInstructions: entry('render_prompts.py', RENDER),
    renderSvgPng,
  },
})
