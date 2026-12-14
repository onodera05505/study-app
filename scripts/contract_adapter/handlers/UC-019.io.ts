import { mkdir } from 'node:fs/promises'
import { defineHandler, type ExampleLine } from '../kit/protocol'
import type { Place } from '../kit/ta'
import { BROKEN_JSON, copyFixtureDirs, ioEntry, type Preconditions } from '../kit/ta2'

const ENG = 'data/eng'
const TERM = 'コンピュータの 5 つの働き'
const FIELD = 'コンピュータの仕組み'

const ROADMAP = {
  group_by: 'chapter',
  units: [
    {
      order: 1,
      round: 1,
      chapter: 'コンピュータを形づくる部品',
      topic_id: 1,
      term: TERM,
      field: FIELD,
      middle: 'コンピュータを形づくる部品',
      summary: 'どんなコンピュータも、受け取る・覚える・…',
    },
  ],
}

const QUESTIONS = {
  bundle: 1,
  questions: [
    {
      qid: 't1-1',
      topic_id: 1,
      term: TERM,
      stem: '…',
      choices: { ア: '…', イ: '…', ウ: '…', エ: '…' },
      answer: 'イ',
      reason: '制御は部品の動く順と中身を指図する働きで…',
      choice_notes: { イ: '正解。どの部品がいつ動くかを決めて指図するのが制御に当たる。' },
      tests_goal: 1,
    },
  ],
}

const EXPLAIN_TERMS = { terms: [{ term: TERM, goal: 1 }] }

const DELIVERED = {
  materials: [
    {
      topic_id: 1,
      term: TERM,
      explanation: `**${TERM}**は…`,
      detail: '### しくみ\n![…](/figures/materials/eng/1-1.svg)\n…',
    },
  ],
}

const snapshotOf = (cycle: number) => ({
  cycle,
  units: [{ order: 1, topic_id: 1, term: TERM, field: FIELD }],
  questions: [{ qid: 't1-1', topic_id: 1, tests_goal: 1, field: FIELD, answer: 'イ' }],
})

const ANSWERS_C7 = {
  answers: { 't17-1': 'ウ', 't17-2': 'ア' },
  units: [{ topic_id: 17, minutes: 6, understood: 3, confusing: '2 進数と 16 進数（単位名のみ）と少し混ざりかけた', unknown_terms: [] }],
}

const ANSWERS_C11 = { answers: {}, units: [{ understood: 3 }, { topic_id: '17' }, { topic_id: 999 }, { topic_id: 2, understood: 5 }] }

const GRADES_C6 = { grades: { CPU: 2 } }

async function engWorld(p: Place): Promise<void> {
  await p.writeJson(`${ENG}/roadmap.json`, ROADMAP)
  await p.writeJson(`${ENG}/roadmap_questions/bundle_01.json`, QUESTIONS)
  await p.writeJson(`${ENG}/explain_terms.json`, EXPLAIN_TERMS)
  await p.writeJson(`${ENG}/materials_v3/roadmap.json`, DELIVERED)
  await p.copyFromRepo('public/figures/materials/eng/1-1.svg')
}

const none = async () => {}
const eng = async (p: Place) => engWorld(p)
const packOut = async (p: Place, line: ExampleLine) => {
  await engWorld(p)
  await mkdir(p.abs(String(line.request?.out)), { recursive: true })
}
const repoFile = (rel: string) => async (p: Place) => {
  await engWorld(p)
  await p.copyFromRepo(rel)
}
const engWith = (rel: string, content: string | object) => async (p: Place) => {
  await engWorld(p)
  if (typeof content === 'string') await p.write(rel, content)
  else await p.writeJson(rel, content)
}

const fixtures = (p: Place, line: ExampleLine) => copyFixtureDirs(p, line, 'learner-pack')
const io = (table: Preconditions) => ioEntry(table, fixtures)

export default defineHandler({
  uc: 'UC-019',
  parallel: true,
  operations: {
    readLearnerTemplate: io({ ok: (p) => p.copyFromRepo('scripts/prompts/roadmap_learner.md') }),
    readRegistryLearning: io({ ok: none, notRoadmap: none, missing: none }),
    readRoadmap: io({ ok: eng, missing: none, unreadable: none }),
    readRoadmapQuestions: io({ ok: eng, missing: none, unreadable: none }),
    readExplainTerms: io({ ok: eng, missing: none, unreadable: none }),
    readDeliveredBody: io({ ok: eng, missing: none, unreadable: none }),
    readFigure: io({ ok: eng, okInFixture: none, missing: eng }),
    writePackRoadmap: io({ ok: packOut }),
    writePackUnit: io({ ok: packOut }),
    writePackQuiz: io({ ok: packOut }),
    writePackExplain: io({ ok: packOut }),
    writePackFigure: io({
      ok: eng,
      keepsSubpath: async (p) => {
        await engWorld(p)
        await p.copyFromRepo('public/figures/materials/eng/1-1.svg', 'public/figures/materials/eng/a/1-1.svg')
      },
      notDrawable: none,
      notWellFormed: none,
    }),
    readLearnerAnswers: io({
      looseRows: engWith('../learner_packs/eng_c11/learner_answers.json', ANSWERS_C11),
      ok: engWith(`${ENG}/eval/learner_c7_answers.json`, ANSWERS_C7),
      missing: eng,
      unreadable: repoFile(`${ENG}/eval/learner_c7_report.md`),
    }),
    readExplainGrades: io({
      ok: engWith(`${ENG}/eval/explain_c6_grade.json`, GRADES_C6),
      missing: eng,
      unreadable: repoFile(`${ENG}/eval/learner_c6_report.md`),
    }),
    readPackSnapshot: io({
      ok: engWith(`${ENG}/eval/pack_cycle_8.json`, snapshotOf(8)),
      missing: eng,
      unreadable: engWith(`${ENG}/eval/pack_cycle_12.json`, BROKEN_JSON),
    }),
    readCycleResult: io({
      ok: repoFile(`${ENG}/eval/cycle_6.json`),
      missing: eng,
      unreadable: engWith(`${ENG}/eval/cycle_14.json`, BROKEN_JSON),
    }),
    writePackSnapshot: io({
      exists: engWith(`${ENG}/eval/pack_cycle_6.json`, snapshotOf(6)),
      ok: eng,
    }),
    writeCycleResult: io({
      exists: repoFile(`${ENG}/eval/cycle_6.json`),
      ok: eng,
    }),
    writeLearnerInstructions: io({ ok: eng }),
  },
})
