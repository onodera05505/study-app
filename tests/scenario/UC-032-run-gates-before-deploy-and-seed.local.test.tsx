import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { join } from 'node:path'
import {
  type Run,
  type Shadow,
  type Tool,
  type World,
  argsOf,
  backupRuns,
  deployRuns,
  indexOf,
  makeShadow,
  removeShadows,
  runCommand,
  runProcedure,
  seedRuns,
  tail,
  toolRuns,
} from '../server/UC-032_fixture.local'

const LEARNING = 'eng'
const TOPICS = 12
const SEED = [
  '-- UC-032 のシナリオの仕込みの投入（学ぶ順と回を持つ論点）',
  ...Array.from(
    { length: TOPICS },
    (_, i) => `INSERT INTO topics (term, syllabus_item_id, sort_order, round) VALUES ('論点${i + 1}', 1, ${i + 1}, '${Math.floor(i / 4) + 1}');`,
  ),
  '',
].join('\n')

const WORLD: World = {
  modes: { check_source: 'real', check_roadmap_registry: 'real' },
  applySeed: true,
}
const GATES: Tool[] = ['check_source', 'check_roadmap_registry', 'check_docs', 'check_render']

let shadow: Shadow
const steps: Record<string, Run> = {}

beforeAll(async () => {
  shadow = makeShadow('scenario', { copy: ['scripts', 'src', 'public', 'portal'], seeds: { [LEARNING]: SEED }, remote: { topics: [] } })
  const script = (name: string) => join(shadow.root, 'scripts', name)
  steps.source = await runCommand(shadow, 'python3', [script('check_source.py')], WORLD)
  steps.registry = await runCommand(shadow, 'python3', [script('check_roadmap_registry.py'), LEARNING], WORLD)
  steps.seed = await runProcedure(shadow, 'seed_remote.sh', [LEARNING], WORLD)
  steps.deploy = await runProcedure(shadow, 'deploy-pages.sh', [LEARNING], WORLD)
}, 600_000)

afterAll(async () => {
  await removeShadows()
}, 120_000)

describe('UC-032 配備と投入の前に門を回し、通らない物を本番に出さない', () => {
  // @scenario UC-032
  it('ソースの門と登録簿の門が通り、投入が控えのあとに本番の保存先へ入って突き合わさり、門がすべて通った配信物で配信される', () => {
    expect(steps.source.code, `ソースの門が通さなかった:\n${tail(steps.source)}`).toBe(0)
    expect(steps.registry.code, `登録簿の門が通さなかった:\n${tail(steps.registry)}`).toBe(0)

    const seed = steps.seed
    expect(seed.code, `投入が完了しなかった:\n${tail(seed)}`).toBe(0)
    const seeds = seedRuns(seed)
    expect(seeds.length, '投入を流していない').toBeGreaterThan(0)
    expect(seeds.every((e) => e.side === 'remote'), '本番の保存先（--remote）へ流していない').toBe(true)
    expect(toolRuns(seed, 'check_seed').length, '流す前の投入の検査を回していない').toBeGreaterThan(0)
    const firstSeed = Math.min(...seeds.map((e) => indexOf(seed, e)))
    expect(Math.max(...toolRuns(seed, 'check_seed').map((e) => indexOf(seed, e))), '流す前の投入の検査が投入より後').toBeLessThan(firstSeed)
    const backups = backupRuns(seed)
    expect(backups.length, '本番の保存先の控えを取っていない').toBeGreaterThan(0)
    expect(Math.min(...backups.map((e) => indexOf(seed, e))), '控えより先に投入している').toBeLessThan(firstSeed)
    const verifies = toolRuns(seed, 'verify_seed_remote')
    expect(verifies.length, '投入後の突き合わせを回していない').toBeGreaterThan(0)
    expect(verifies.every((e) => !argsOf(e).includes('--local')), '本番でなく手元を突き合わせている').toBe(true)
    expect(Math.max(...verifies.map((e) => indexOf(seed, e))), '突き合わせが投入より前').toBeGreaterThan(firstSeed)

    const deploy = steps.deploy
    expect(deploy.code, `配信が成功で終わらなかった:\n${tail(deploy)}`).toBe(0)
    const deployed = deployRuns(deploy)
    expect(deployed.length, '配信していない').toBeGreaterThan(0)
    const firstDeploy = Math.min(...deployed.map((e) => indexOf(deploy, e)))
    for (const g of GATES) {
      const calls = toolRuns(deploy, g)
      expect(calls.length, `配備の手続きが ${g} を回していない`).toBeGreaterThan(0)
      expect(Math.max(...calls.map((e) => indexOf(deploy, e))), `${g} が配信より後`).toBeLessThan(firstDeploy)
    }
  })
})
