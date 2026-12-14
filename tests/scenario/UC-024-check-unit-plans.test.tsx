import { spawnSync } from 'node:child_process'
import { cpSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

const REPO = decodeURIComponent(new URL('../../', import.meta.url).pathname).replace(/\/$/, '')
const DATA = 'data/ip'

type Finding = { kind: string; where: string; reason: string }
type GateResult = {
  exitCode: number
  units: number
  topics: number
  stops: Finding[]
  warnings: Finding[]
  limits: { groupTopicsMax: number; groupTopicsMinWarn: number; prerequisitesMax: number }
}
type UnitPlan = { groups: { topics: number[] }[] }

let root = ''

function checkUnitPlans(data: string): { status: number | null; json: unknown; stderr: string } {
  const p = spawnSync('python3', [join(REPO, 'scripts', 'check_unit_plans.py'), '--data', data], {
    cwd: root,
    encoding: 'utf8',
    timeout: 120_000,
  })
  let json: unknown = null
  try {
    json = JSON.parse(p.stdout)
  } catch {
    json = null
  }
  return { status: p.status, json, stderr: `${p.stderr ?? ''}${p.error ? String(p.error) : ''}` }
}

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'uc024-'))
  mkdirSync(join(root, DATA), { recursive: true })
  for (const f of ['unit_plans', 'syllabus.json', 'topics.json']) {
    cpSync(join(REPO, DATA, f), join(root, DATA, f), { recursive: true })
  }
  mkdirSync(join(root, 'src/shared'), { recursive: true })
  cpSync(join(REPO, 'src/shared/targets.json'), join(root, 'src/shared/targets.json'))
})

afterEach(() => {
  rmSync(root, { recursive: true, force: true })
})

describe('UC-024 資格対策の単元の構成を教材の門で確かめる', () => {
  // @scenario UC-024
  it('資格対策の学びの単元の構成を教材の門にかけ、止める理由が無いので通った結果と見た数と警告を受け取る', () => {
    const planDir = join(root, DATA, 'unit_plans')
    const plans = readdirSync(planDir)
      .filter((n) => /^[0-9]{2}\.json$/.test(n))
      .map((n) => JSON.parse(readFileSync(join(planDir, n), 'utf8')) as UnitPlan)
    const topicCount = plans.reduce((sum, p) => sum + p.groups.reduce((s, g) => s + g.topics.length, 0), 0)

    const gate = checkUnitPlans(DATA)
    const result = gate.json as GateResult
    expect(result, `教材の門の結果が標準出力の JSON に無い: ${gate.stderr}`).not.toBeNull()

    expect(result.stops, `止める理由が当たった: ${JSON.stringify(result.stops)}`).toEqual([])

    expect(result.units, '見た単元の数が単元の構成の数と違う').toBe(plans.length)
    expect(result.topics, '見た論点の数が単元の構成にある論点の数と違う').toBe(topicCount)
    expect(Array.isArray(result.warnings), '警告が結果に無い').toBe(true)
    for (const w of result.warnings) {
      expect(w.kind, '警告でない種類が警告に入っている').toBe('groupTooSmall')
      expect(w.where.length, '警告の箇所が無い').toBeGreaterThan(0)
      expect(w.reason.length, '警告の理由が無い').toBeGreaterThan(0)
    }

    expect(result.exitCode, '止める理由が無いのに通していない').toBe(0)
    expect(gate.status, '通した結果と終了コードが食い違う').toBe(0)

    expect(result.units, '資格対策の学びなのに単元の構成を 1 つも見ていない').toBeGreaterThan(0)
    expect(result.topics, '見た論点が無い').toBeGreaterThan(0)
  }, 180_000)
})
