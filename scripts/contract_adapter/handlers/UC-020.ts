import { defineHandler, Unanswerable } from '../kit/protocol'
import { inShadow, kanjiSource, keyOf, runScript, writeJson } from '../kit/tb'
import { answerOf, argsOf } from '../kit/td'
import type { Shadow } from '../kit/tool'

const LABELS = ['ア', 'イ', 'ウ', 'エ'] as const

async function writeBundleLearning(shadow: Shadow, key: string, count: number, brokenMaterials: boolean): Promise<void> {
  const k = kanjiSource()
  const terms = Array.from({ length: count }, () => k(4))
  const units = terms.map((term, i) => ({ order: i + 1, day: 1, topic_id: i + 1, term, field: '分野', middle: '中項目', summary: `${k(6)}の要約`, prereq: [], goals: [1], sources: [] }))
  await writeJson(shadow, `data/${key}/roadmap.json`, { target: '仕込み', per_day: 3, days: 3, unit_count: count, dropped_no_goal: [], units })
  await writeJson(shadow, `data/${key}/sources/collected.json`, { collected_at: '2026-11-19', collector: 'collected', sources: [{ name: `${k(6)}の手引き`, fetched: true, outline: [] }] })
  await writeJson(shadow, `data/${key}/material_bundles/bundle_01.json`, {
    bundle: 'bundle_01',
    topics: units.map((u) => ({ topic_id: u.topic_id, term: u.term, field: u.field, middle: u.middle, summary: u.summary, goals: u.goals, prereq: [], sources: [] })),
  })
  const materials = units.map((u) => ({
    topic_id: u.topic_id,
    term: u.term,
    explanation: `**${u.term}**とは、${k(10)}のことです。\n\n- **キーワード**: ${k(2)}・${k(2)}・${k(2)}\n\n選考では、${k(8)}を話せるかが見られます。`,
    detail: `### しくみ\n${k(12)}が${k(8)}になります。\n### 面接で話すなら\n${k(10)}を話します。`,
    sources: [],
  }))
  if (brokenMaterials) await shadow.write(`data/${key}/materials/bundle_01.json`, '{"bundle": "bundle_01", "materials": [')
  else await writeJson(shadow, `data/${key}/materials/bundle_01.json`, { bundle: 'bundle_01', materials })
  const questions = units.flatMap((u, i) =>
    [1, 2].map((n) => {
      const answer = LABELS[(i * 2 + n) % 4]
      return {
        qid: `t${u.topic_id}-${n}`,
        topic_id: u.topic_id,
        term: u.term,
        stem: `${k(12)}として合うものはどれか。`,
        choices: Object.fromEntries(LABELS.map((l) => [l, `${k(16)}を選ぶ`])),
        answer,
        reason: `${k(10)}がしくみの段にあります。`,
        choice_notes: Object.fromEntries(LABELS.map((l) => [l, l === answer ? `正解。${k(8)}を選んでいます。` : `${k(8)}を見ていません。`])),
        tests_goal: 1,
      }
    }),
  )
  await writeJson(shadow, `data/${key}/roadmap_questions/bundle_01.json`, { bundle: 'bundle_01', questions })
}

const PRECONDITIONS: Record<string, (shadow: Shadow, key: string) => Promise<void>> = {
  pass: (shadow, key) => writeBundleLearning(shadow, key, 8, false),
  badArguments: (shadow, key) => writeBundleLearning(shadow, key, 2, false),
  unknownLearning: (shadow, key) => writeBundleLearning(shadow, key, 2, true),
  notRoadmap: (shadow, key) => writeBundleLearning(shadow, key, 2, true),
  noAssignment: (shadow, key) => writeBundleLearning(shadow, key, 2, false),
  notRoadmapBeforeNoAssignment: (shadow, key) => writeBundleLearning(shadow, key, 2, false),
}

export default defineHandler({
  uc: 'UC-020',
  parallel: true,
  operations: {
    checkRoadmapBundle: async (line) => {
      const prepare = PRECONDITIONS[line.case]
      if (!prepare) throw new Unanswerable(`UC-020 checkRoadmapBundle の例 ${line.case} の前提を知らない`)
      const key = keyOf(line.request)
      return inShadow(async (shadow) => {
        await prepare(shadow, key)
        return answerOf(await runScript(shadow, 'check_roadmap_bundle.py', argsOf(line.request)), [0, 1])
      })
    },
  },
})
