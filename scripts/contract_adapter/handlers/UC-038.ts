import { defineHandler, Unanswerable, type ExampleLine, type Operation } from '../kit/protocol'
import { argsOf } from '../kit/td'
import { REPO_ROOT, runTool, toolAnswer } from '../kit/tool'

const tool = (script: string, positional: string[] = []): Operation => async (line: ExampleLine) => {
  if (line.case !== 'ok') throw new Unanswerable(`UC-038 ${line.operation} の例 ${line.case} の前提を知らない`)
  const run = await runTool(['python3', `scripts/${script}`, ...argsOf(line.request, { positional })], { cwd: REPO_ROOT, timeoutMs: 300_000 })
  return toolAnswer(run, (r) => ({ exitCode: r.code }))
}

export default defineHandler({
  uc: 'UC-038',
  parallel: true,
  operations: {
    checkAnswerability: tool('check_answerability.py', ['exam']),
    checkAnswerabilityMaterials: tool('check_answerability_materials.py'),
    checkClassified: tool('check_classified.py'),
    checkMaterialCoverage: tool('check_material_coverage.py'),
    specInventory: tool('spec_inventory.py', ['path']),
  },
})
