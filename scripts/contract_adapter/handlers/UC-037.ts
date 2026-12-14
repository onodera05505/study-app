import { defineHandler, Unanswerable, type ExampleLine, type Operation } from '../kit/protocol'
import { argsOf } from '../kit/td'
import { REPO_ROOT, runTool, toolAnswer } from '../kit/tool'

const tool = (script: string): Operation => async (line: ExampleLine) => {
  if (line.case !== 'ok') throw new Unanswerable(`UC-037 ${line.operation} の例 ${line.case} の前提を知らない`)
  const run = await runTool(['python3', `scripts/${script}`, ...argsOf(line.request)], { cwd: REPO_ROOT, timeoutMs: 300_000 })
  return toolAnswer(run, (r) => ({ exitCode: r.code }))
}

export default defineHandler({
  uc: 'UC-037',
  parallel: true,
  operations: { checkDocs: tool('check_docs.py'), checkFeedbackLedger: tool('check_feedback_ledger.py') },
})
