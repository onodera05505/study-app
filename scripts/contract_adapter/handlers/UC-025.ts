import { defineHandler, Unanswerable } from '../kit/protocol'
import {
  answerOf, chunk, field, inShadow, kanjiSource, keyOf, planOf, range, removeFile, runScript, writeJson, writeLearning, writePlan,
  type SyllabusUnit, type TopicSeed,
} from '../kit/tb'
import type { Shadow } from '../kit/tool'

type Material = { topic_id: number; term: string; explanation: string; detail: string }

const REWRITTEN = 'materials_v4'
const PREVIOUS = 'materials_v3'

const UNIT_21: SyllabusUnit = { no: 21, name: '単元二十一', items: [54] }
const UNIT_5: SyllabusUnit = { no: 5, name: '単元五', items: [12] }

function material(fresh: (n: number) => string, t: TopicSeed, extra = ''): Material {
  return {
    topic_id: t.id,
    term: t.term,
    explanation: `**${t.term}**とは、${fresh(12)}です。${extra}\n- **キーワード**: ${fresh(3)}\n\n- ${fresh(14)}です。`,
    detail: `### ${fresh(6)}\n${fresh(24)}です。\n### 混同しやすい用語\n- **${fresh(3)}** — ${fresh(12)}です。`,
  }
}

async function ipRewritten(shadow: Shadow, key: string) {
  const fresh = kanjiSource()
  const topics: TopicSeed[] = range(201, 32).map((id) => ({ id, term: fresh(3), item: 54 }))
  await writeLearning(shadow, key, { units: [UNIT_21], topics })
  const groups = chunk([...range(209, 8), ...range(201, 8), ...range(217, 16)], [8, 8, 8, 8])
  await writePlan(shadow, key, planOf(UNIT_21, groups))
  for (const [i, ids] of groups.entries()) {
    const bundle = `21-${i + 1}`
    await writeJson(shadow, `data/${key}/${REWRITTEN}/${bundle}.json`, { bundle, materials: ids.map((id) => material(fresh, topics.find((t) => t.id === id)!)) })
  }
  const t201 = topics.find((t) => t.id === 201)!
  await writeJson(shadow, `data/${key}/${PREVIOUS}/expl_01.json`, {
    bundle: 'expl_01',
    materials: [{ topic_id: 201, term: t201.term, explanation: `**${t201.term}**とは、${fresh(6)}80${fresh(6)}です。`, detail: `### ${fresh(6)}\n${fresh(24)}です。` }],
  })
}

async function apStopped(shadow: Shadow, key: string) {
  const fresh = kanjiSource()
  const topics: TopicSeed[] = range(101, 8).map((id) => ({ id, term: fresh(3), item: 12 }))
  await writeLearning(shadow, key, { units: [UNIT_5], topics })
  await writePlan(shadow, key, planOf(UNIT_5, [range(101, 8)]))
  const materials = topics.map((t) => material(fresh, t, t.id === 105 ? `試験では${fresh(8)}です。` : ''))
  await writeJson(shadow, `data/${key}/${REWRITTEN}/05-1.json`, { bundle: '05-1', materials })
  const t105 = topics.find((t) => t.id === 105)!
  await writeJson(shadow, `data/${key}/material_figures/105.json`, {
    topic_id: 105,
    term: t105.term,
    figures: [1, 2].map((id) => ({ id, type: 'blocks', caption: `${fresh(14)}を表します。`, after: 'explanation', nodes: [], edges: [] })),
  })
}

async function bareLearning(shadow: Shadow, key: string) {
  const fresh = kanjiSource()
  await writeLearning(shadow, key, { units: [UNIT_21], topics: range(201, 5).map((id) => ({ id, term: fresh(3), item: 54 })) })
}

const PRECONDITIONS: Record<string, (shadow: Shadow, key: string) => Promise<void>> = {
  pass: ipRewritten,
  passWithoutRewrittenGeneration: bareLearning,
  stopped: apStopped,
  unknownLearning: ipRewritten,
  notQualification: ipRewritten,
  notRewrittenGeneration: ipRewritten,
  notQualificationBeforeNotRewrittenGeneration: ipRewritten,
  syllabusMissing: async (shadow, key) => {
    await bareLearning(shadow, key)
    await removeFile(shadow, `data/${key}/syllabus.json`)
  },
  syllabusUnreadable: async (shadow, key) => {
    await bareLearning(shadow, key)
    await shadow.write(`data/${key}/syllabus.json`, '{"items": [')
  },
}

export default defineHandler({
  uc: 'UC-025',
  parallel: true,
  operations: {
    checkMaterialStyle: async (line) => {
      if (line.case === 'badArguments') {
        const dir = field(line.request, 'dir')
        const data = field(line.request, 'data')
        return inShadow(async (shadow) => {
          await ipRewritten(shadow, 'ip')
          const args = [...(data === undefined ? [] : ['--data', data]), ...(dir === undefined ? [] : ['--dir', dir])]
          return answerOf(await runScript(shadow, 'check_material_style.py', args), [0, 1])
        })
      }
      const prepare = PRECONDITIONS[line.case]
      if (!prepare) throw new Unanswerable(`UC-025 checkMaterialStyle の例 ${line.case} の前提を知らない`)
      const key = keyOf(line.request)
      const dir = field(line.request, 'dir')
      return inShadow(async (shadow) => {
        await prepare(shadow, key)
        const args = ['--data', `data/${key}`, ...(dir === undefined ? [] : ['--dir', dir])]
        return answerOf(await runScript(shadow, 'check_material_style.py', args), [0, 1])
      })
    },
  },
})
