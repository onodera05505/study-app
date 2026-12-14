import { readdir } from 'node:fs/promises'
import { copySeed, readSeed } from '../../../tests/server/UC-027_seed_fixture'
import { defineHandler, type ExampleLine, type Operation } from '../kit/protocol'
import { answerOf, argsOf, flowInto, inShadow, premise, unknownCase, type ProjectShadow } from '../kit/td'

const py = (script: string, args: string[]) => ['python3', `scripts/${script}`, ...args]

async function buildSeedIn(shadow: ProjectShadow, line: ExampleLine, data: string, extra: string[] = []): Promise<void> {
  premise(await shadow.run(py('build_seed.py', ['--data', data, ...extra])), `${data} の投入の組み立て`, line)
}

async function afterMissing(shadow: ProjectShadow, data: string): Promise<void> {
  const rel = `${data}/material_figures/205.json`
  const spec = await shadow.readJson(rel)
  const figure = (spec.figures as Array<Record<string, unknown>>).find((f) => f.id === 1)
  if (!figure) throw new Error('前提: 論点 205 の図 1 の仕様が無い')
  figure.after = '### しくみ'
  await shadow.writeJson(rel, spec)
}

async function breakUnitPlan(shadow: ProjectShadow, data: string): Promise<void> {
  const files = (await readdir(shadow.path(`${data}/unit_plans`))).filter((n) => n.endsWith('.json')).sort()
  if (files.length === 0) throw new Error(`前提: ${data} に単元の構成が無い`)
  const rel = `${data}/unit_plans/${files[0]}`
  const plan = await shadow.readJson(rel)
  const groups = plan.groups as Array<{ topics: number[] }>
  groups[groups.length - 1].topics.push(999999)
  await shadow.writeJson(rel, plan)
}

const buildSeed: Operation = (line) => {
  const args = argsOf(line.request)
  switch (line.case) {
    case 'ok':
      return inShadow({ learnings: ['ip'] }, async (s) => answerOf(await s.run(py('build_seed.py', args))))
    case 'unchanged':
      return inShadow({ learnings: ['fe'] }, async (s) => answerOf(await s.run(py('build_seed.py', args))))
    case 'unknownLearning':
      return inShadow({}, async (s) => {
        await s.learning('ip', 'zzz')
        return answerOf(await s.run(py('build_seed.py', args)))
      })
    case 'planStops':
      return inShadow({ learnings: ['ap'] }, async (s) => {
        await breakUnitPlan(s, 'data/ap')
        return answerOf(await s.run(py('build_seed.py', args)))
      })
    case 'unknownLearningBeforePlanStops':
      return inShadow({}, async (s) => {
        await s.learning('ip', 'zzz')
        await breakUnitPlan(s, 'data/zzz')
        return answerOf(await s.run(py('build_seed.py', args)))
      })
    default:
      unknownCase(line)
  }
}

const attachMaterialFigures: Operation = (line) => {
  const args = argsOf(line.request)
  switch (line.case) {
    case 'ok':
      return inShadow({ learnings: ['ip'] }, async (s) => answerOf(await s.run(py('attach_material_figures.py', args)), [0, 1]))
    case 'withProblems':
      return inShadow({ learnings: ['ip'] }, async (s) => {
        await afterMissing(s, 'data/ip')
        return answerOf(await s.run(py('attach_material_figures.py', args)), [0, 1])
      })
    case 'missing':
      return inShadow({}, async (s) => answerOf(await s.run(py('attach_material_figures.py', args)), [0, 1]))
    default:
      unknownCase(line)
  }
}

const checkFigureSpecs: Operation = (line) => {
  const args = argsOf(line.request)
  switch (line.case) {
    case 'ok':
      return inShadow({ learnings: ['ip'] }, async (s) => answerOf(await s.run(py('render_material_figures.py', args)), [0, 1]))
    case 'afterMissing':
      return inShadow({ learnings: ['ip'] }, async (s) => {
        await afterMissing(s, 'data/ip')
        return answerOf(await s.run(py('render_material_figures.py', args)), [0, 1])
      })
    case 'missing':
      return inShadow({}, async (s) => answerOf(await s.run(py('render_material_figures.py', args)), [0, 1]))
    default:
      unknownCase(line)
  }
}

const checkRender: Operation = (line) => {
  const args = argsOf(line.request, { positional: ['learning'] })
  const run = (s: ProjectShadow) => s.run(['bash', 'scripts/check_render.sh', ...args], 120_000)
  switch (line.case) {
    case 'ok':
      return inShadow({ learnings: ['ip'] }, async (s) => answerOf(await run(s), [0, 1]))
    case 'unknownLearning':
      return inShadow({}, async (s) => {
        await s.learning('ip', 'zzz')
        return answerOf(await run(s), [0, 1])
      })
    default:
      unknownCase(line)
  }
}

const checkSeed: Operation = (line) => {
  const args = argsOf(line.request)
  const run = (s: ProjectShadow) => s.run(py('check_seed.py', args))
  switch (line.case) {
    case 'ok':
      return inShadow({ learnings: ['ip'] }, async (s) => {
        await buildSeedIn(s, line, 'data/ip')
        return answerOf(await run(s), [0, 1])
      })
    case 'withProblems':
      return inShadow({ learnings: ['ap'] }, async (s) => {
        await buildSeedIn(s, line, 'data/ap', ['--exam-name', '登録簿と違う試験名', '--out', 'data/ap/seed_wrong_citation.sql'])
        return answerOf(await run(s), [0, 1])
      })
    case 'seedMissing':
      return inShadow({ learnings: ['ip'] }, async (s) => answerOf(await run(s), [0, 1]))
    case 'unknownLearning':
      return inShadow({ learnings: ['ip'] }, async (s) => {
        await s.learning('ip', 'zzz')
        await buildSeedIn(s, line, 'data/ip')
        return answerOf(await run(s), [0, 1])
      })
    case 'seedMissingBeforeUnknownLearning':
      return inShadow({}, async (s) => {
        await s.learning('ip', 'zzz')
        return answerOf(await run(s), [0, 1])
      })
    default:
      unknownCase(line)
  }
}

const verifySeedRemote: Operation = (line) => {
  const args = argsOf(line.request)
  const run = (s: ProjectShadow) => s.run(py('verify_seed_remote.py', args), 120_000)
  switch (line.case) {
    case 'ok':
      return inShadow({ learnings: ['ip'] }, async (s) => {
        await buildSeedIn(s, line, 'data/ip')
        flowInto(s.localDb, await readSeed(s.root, 'ip'))
        return answerOf(await run(s), [0, 1])
      })
    case 'mismatch':
      return inShadow({ learnings: ['ip'] }, async (s) => {
        await buildSeedIn(s, line, 'data/ip')
        return answerOf(await run(s), [0, 1])
      })
    case 'seedMissing':
      return inShadow({ learnings: ['ip'] }, async (s) => answerOf(await run(s), [0, 1]))
    case 'unknownLearning':
      return inShadow({ learnings: ['ip'] }, async (s) => {
        await buildSeedIn(s, line, 'data/ip')
        await s.learning('ip', 'zzz')
        await copySeed(s.root, 'ip', 'zzz')
        return answerOf(await run(s), [0, 1])
      })
    default:
      unknownCase(line)
  }
}

const listDeliveredMaterials: Operation = (line) => {
  const args = argsOf(line.request)
  const run = (s: ProjectShadow) => s.run(py('material_generations.py', args))
  switch (line.case) {
    case 'ok':
    case 'refusalOnlyPasses':
      return inShadow({ learnings: ['ip'] }, async (s) => answerOf(await run(s)))
    case 'unknownLearning':
      return inShadow({}, async (s) => {
        await s.learning('ip', 'zzz')
        return answerOf(await run(s))
      })
    default:
      unknownCase(line)
  }
}

export default defineHandler({
  uc: 'UC-027',
  parallel: true,
  operations: { buildSeed, attachMaterialFigures, checkFigureSpecs, checkRender, checkSeed, verifySeedRemote, listDeliveredMaterials },
})
