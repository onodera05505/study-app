import { rm } from 'node:fs/promises'
import { copySeed } from '../../../tests/server/UC-027_seed_fixture'
import {
  makeShadow,
  OTHER_ACCOUNT,
  runProcedure,
  withoutPinnedTool,
  type Shadow,
  type StorageSpec,
  type World,
} from '../../../tests/server/UC-032_fixture.local'
import { defineHandler, type Answer, type Operation } from '../kit/protocol'
import { answerOf, argsOf, inShadow, premise, unknownCase } from '../kit/td'
import { toolErrorCode } from '../kit/tool'

const checkRoadmapRegistry: Operation = (line) => {
  if (!['ok', 'okQualification', 'noLearning', 'unknownLearning'].includes(line.case)) unknownCase(line)
  const args = argsOf(line.request, { positional: ['learning'] })
  return inShadow({}, async (s) => answerOf(await s.run(['python3', 'scripts/check_roadmap_registry.py', ...args]), [0, 1]))
}

const checkSource: Operation = (line) => {
  if (!['ok', 'unknownArgument'].includes(line.case)) unknownCase(line)
  const args = argsOf(line.request)
  return inShadow({}, async (s) => answerOf(await s.run(['python3', 'scripts/check_source.py', ...args]), [0, 1]))
}

const seedRemote: Operation = (line) => {
  const args = argsOf(line.request, { positional: ['learning'] })
  const run = (s: Parameters<Parameters<typeof inShadow>[1]>[0]) => s.run(['bash', 'scripts/seed_remote.sh', ...args], 180_000)
  switch (line.case) {
    case 'ok':
      return inShadow({ learnings: ['ip'] }, async (s) => {
        premise(await s.run(['python3', 'scripts/build_seed.py', '--data', 'data/ip']), 'ip の投入の組み立て', line)
        return answerOf(await run(s), [0, 1])
      })
    case 'unknownLearning':
      return inShadow({ learnings: ['ip'] }, async (s) => {
        premise(await s.run(['python3', 'scripts/build_seed.py', '--data', 'data/ip']), 'ip の投入の組み立て', line)
        await s.learning('ip', 'zzz')
        await copySeed(s.root, 'ip', 'zzz')
        return answerOf(await run(s), [0, 1])
      })
    case 'seedMissing':
    case 'mistypedLocalBeforeSeedMissing':
      return inShadow({ learnings: ['fe'] }, async (s) => answerOf(await run(s), [0, 1]))
    default:
      unknownCase(line)
  }
}

export async function runDeployProcedure(
  script: string,
  args: string[],
  storage: { remote?: StorageSpec; local?: StorageSpec } = {},
  world: World = {},
  prepare: (shadow: Shadow) => void = () => {},
): Promise<Answer> {
  const shadow = makeShadow('adapter', { copy: ['scripts', 'src', 'public', 'portal'], remote: storage.remote, local: storage.local })
  try {
    prepare(shadow)
    const run = await runProcedure(shadow, script, args, world)
    const code = toolErrorCode(run.out)
    if (code !== null) return { error: code }
    return { response: { exitCode: run.code } }
  } finally {
    await rm(shadow.dir, { recursive: true, force: true })
  }
}

const DEPLOY_PAGES_PREMISE: Record<string, { world: World; pinned: boolean }> = {
  ok: { world: {}, pinned: true },
  pinnedToolMissing: { world: { accountEnv: null }, pinned: false },
  envAccountDiffersWithoutPinnedTool: { world: { accountEnv: OTHER_ACCOUNT }, pinned: false },
}

const deployPages: Operation = (line) => {
  const premise = DEPLOY_PAGES_PREMISE[line.case]
  if (!premise) unknownCase(line)
  return runDeployProcedure(
    'deploy-pages.sh',
    argsOf(line.request, { positional: ['learning'] }),
    {},
    premise.world,
    premise.pinned ? undefined : withoutPinnedTool,
  )
}

const checkD1Rounds: Operation = (line) => {
  if (line.case !== 'ok') unknownCase(line)
  const topics = [
    { sortOrder: 1, round: 'day-01' },
    { sortOrder: 2, round: 'day-01' },
    { sortOrder: null, round: null },
  ]
  return runDeployProcedure('check_d1_rounds.sh', argsOf(line.request, { positional: ['learning'] }), { remote: { topics }, local: { topics } })
}

export default defineHandler({
  uc: 'UC-032',
  parallel: true,
  operations: { checkRoadmapRegistry, checkSource, seedRemote, deployPages, checkD1Rounds },
})
