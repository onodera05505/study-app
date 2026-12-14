import { defineHandler, Unanswerable, type ExampleLine, type Operation } from '../kit/protocol'
import { runTool, toolAnswer } from '../kit/tool'
import { childEnv, entryOf, makeShadow, removeTemps } from '../../../tests/server/UC-044_fixture.local'

const tool = (name: string): Operation => async (line: ExampleLine) => {
  if (line.case !== 'ok') throw new Unanswerable(`UC-044 ${line.operation} の例 ${line.case} の前提を知らない`)
  const s = makeShadow()
  try {
    let command: string[]
    try {
      command = entryOf(s.root, name)
    } catch (error) {
      throw new Unanswerable(`UC-044 ${line.operation}: ${(error as Error).message}`)
    }
    const run = await runTool(command, { cwd: s.root, env: childEnv(), timeoutMs: 600_000 })
    return toolAnswer(run, (r) => ({ exitCode: r.code }))
  } finally {
    await removeTemps()
  }
}

export default defineHandler({
  uc: 'UC-044',
  operations: { runPortableChecks: tool('run_portable_checks'), classifyChecks: tool('classify_checks') },
})
