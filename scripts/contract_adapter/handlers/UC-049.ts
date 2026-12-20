import { rm } from 'node:fs/promises'
import { join } from 'node:path'
import { answersFile, layGateFixture } from '../../../tests/server/UC-049_fixture'
import { defineHandler, Unanswerable, type ExampleLine, type Operation } from '../kit/protocol'
import { field, inShadow } from '../kit/tb'
import { answerOf, argsOf } from '../kit/td'
import { REPO_ROOT, runTool, type Shadow } from '../kit/tool'

async function breakAnswers(shadow: Shadow, data: string): Promise<void> {
  await rm(shadow.path(join(data, answersFile('2025r07a'))), { force: true })
}

async function breakExplanations(shadow: Shadow, data: string): Promise<void> {
  await shadow.write(join(data, 'pm/explanations/2025r07a-pm01.json'), '{"case_id": "2025r07a-pm01", "items": {')
}

async function emptyPm(shadow: Shadow, data: string): Promise<void> {
  await rm(shadow.path(join(data, 'pm/cases')), { recursive: true, force: true })
}

const PRECONDITIONS: Record<string, (shadow: Shadow, data: string, script: string) => Promise<void>> = {
  pass: async (shadow, data) => layGateFixture(shadow.root, data),
  withStops: async (shadow, data, script) => {
    layGateFixture(shadow.root, data)
    if (script === 'check_pm_cases.py') await breakAnswers(shadow, data)
    else await breakExplanations(shadow, data)
  },
  badArguments: async (shadow, data) => layGateFixture(shadow.root, data),
  unknownLearning: async (shadow, data) => layGateFixture(shadow.root, data),
  noPmSection: async (shadow, data) => layGateFixture(shadow.root, data),
  noCases: async (shadow, data) => {
    layGateFixture(shadow.root, data)
    await emptyPm(shadow, data)
  },
}

function gate(script: string): Operation {
  return async (line: ExampleLine) => {
    const prepare = PRECONDITIONS[line.case]
    if (!prepare) throw new Unanswerable(`UC-049 ${line.operation} の例 ${line.case} の前提を知らない`)
    const data = field(line.request, 'data') ?? 'data/ap'
    return inShadow(async (shadow) => {
      await prepare(shadow, data, script)
      const run = await runTool(['python3', join(REPO_ROOT, 'scripts', script), ...argsOf(line.request)], { cwd: shadow.root, env: process.env, timeoutMs: 60_000 })
      return answerOf(run, [0, 1])
    })
  }
}

export default defineHandler({
  uc: 'UC-049',
  parallel: true,
  operations: {
    checkPmCases: gate('check_pm_cases.py'),
    checkPmExplanations: gate('check_pm_explanations.py'),
  },
})
