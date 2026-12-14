import { defineHandler } from '../kit/protocol'
import { REPO_ROOT } from '../kit/tool'
import { answerOf, argsOf, inShadow } from '../kit/td'
import { existsSync } from 'node:fs'
import { join } from 'node:path'

function namedPlaces(request: Record<string, unknown> | null): { learnings: string[]; copy: string[] } {
  const paths = [request?.data, ...(Array.isArray(request?.solutions) ? (request.solutions as unknown[]) : [])].filter(
    (p): p is string => typeof p === 'string',
  )
  const learnings = new Set<string>()
  const copy = new Set<string>()
  for (const p of paths) {
    const learning = /^data\/([a-z]+)(?:\/|$)/.exec(p)?.[1]
    if (learning && existsSync(join(REPO_ROOT, 'data', learning))) learnings.add(learning)
    const fixture = /^(tests\/fixtures\/[^/]+)(?:\/|$)/.exec(p)?.[1]
    if (fixture && existsSync(join(REPO_ROOT, fixture))) copy.add(fixture)
  }
  return { learnings: [...learnings], copy: [...copy] }
}

export default defineHandler({
  uc: 'UC-021',
  parallel: true,
  operations: {
    checkRoadmap: async (line) =>
      inShadow(namedPlaces(line.request), async (shadow) =>
        answerOf(await shadow.run(['python3', 'scripts/check_roadmap.py', ...argsOf(line.request)], 120_000), [0, 1]),
      ),
  },
})
