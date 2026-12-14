import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { defineHandler, Unanswerable } from '../kit/protocol'
import { argsOf, inShadow } from '../kit/td'
import { REPO_ROOT, toolAnswer, toolErrorCode, unnamedStop } from '../kit/tool'

const LEARNINGS: string[] = Object.keys(JSON.parse(readFileSync(join(REPO_ROOT, 'src', 'shared', 'targets.json'), 'utf8')) as Record<string, unknown>).filter(
  (key) => !key.startsWith('_') && existsSync(join(REPO_ROOT, 'data', key)),
)

function argumentsOf(request: Record<string, unknown> | null): string[] {
  const { command, learning, ids, note, ...rest } = request ?? {}
  return [
    ...(command === undefined ? [] : [String(command)]),
    ...(learning === undefined ? [] : [String(learning)]),
    ...(Array.isArray(ids) ? ids.map(String) : []),
    ...(note === undefined || note === null ? [] : [`--note=${String(note)}`]),
    ...argsOf(rest),
  ]
}

const KNOWN_CASES = ['ok', 'markNoteStartsWithDash']

export default defineHandler({
  uc: 'UC-040',
  parallel: true,
  operations: {
    feedback: async (line) => {
      if (!KNOWN_CASES.includes(line.case)) throw new Unanswerable(`UC-040 feedback の例 ${line.case} の前提を知らない`)
      return inShadow({ learnings: LEARNINGS }, async (shadow) => {
        const run = await shadow.run(['python3', 'scripts/feedback.py', ...argumentsOf(line.request)], 120_000)
        if (/Traceback \(most recent call last\)/.test(run.stderr)) return unnamedStop(run)
        if (run.code === 1 && toolErrorCode(run.stdout) === null) return { response: { exitCode: 1 } }
        return toolAnswer(run, (r) => ({ exitCode: r.code }))
      })
    },
  },
})
