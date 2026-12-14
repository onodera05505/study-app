import { defineHandler, type ExampleLine, type Operation } from '../kit/protocol'
import { answerOf, argsOf, inShadow, unknownCase } from '../kit/td'

const tool =
  (script: string, learnings: string[], codes: number[], positional: string[] = [], git = false): Operation =>
  (line: ExampleLine) => {
    if (line.case !== 'ok') unknownCase(line)
    return inShadow({ learnings, git }, async (s) => answerOf(await s.run(['python3', `scripts/${script}`, ...argsOf(line.request, { positional })], 300_000), codes))
  }

export default defineHandler({
  uc: 'UC-042',
  parallel: true,
  operations: {
    buildAnswerabilityBundles: tool('build_answerability_bundles.py', ['ip'], [0]),
    buildExplanationBundles: tool('build_explanation_bundles.py', ['ip'], [0]),
    buildMaterialBundles: tool('build_material_bundles.py', ['ip'], [0]),
    planMaterialFigures: tool('plan_material_figures.py', ['ap'], [0]),
    planRoadmapFigures: tool('plan_roadmap_figures.py', ['itc'], [0]),
    scanWords: tool('scan_words.py', ['msg'], [0]),
    summarizeReview: tool('summarize_review.py', [], [0, 1]),
    tightenNumberUnits: tool('tighten_number_units.py', ['mkt'], [0]),
    newTarget: tool('new_target.py', [], [0, 1], ['key'], true),
  },
})
