import { spawnSync } from 'node:child_process'
import { cpSync, mkdirSync, mkdtempSync, readdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

const REPO = decodeURIComponent(new URL('../../', import.meta.url).pathname).replace(/\/$/, '')
const SEED = join(REPO, 'tests/fixtures/pm/gate/ap')
const REQUEST = { data: 'data/ap' }

type Finding = { kind: string; where: string; reason: string }
type Run = { status: number | null; result: Record<string, any> | null; out: string }

let root = ''

function gate(script: string, req: typeof REQUEST): Run {
  const p = spawnSync('python3', [join(REPO, 'scripts', script), '--data', req.data], { cwd: root, encoding: 'utf8', timeout: 120_000 })
  const lines = (p.stdout ?? '').split('\n').filter((l) => l.trim() !== '')
  let result: Record<string, any> | null = null
  try {
    result = JSON.parse(lines[lines.length - 1] ?? '')
  } catch {
    result = null
  }
  return { status: p.status, result, out: `${p.stdout ?? ''}${p.stderr ?? ''}` }
}

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'uc049-'))
  cpSync(SEED, join(root, REQUEST.data), { recursive: true })
  mkdirSync(join(root, 'src/shared'), { recursive: true })
  cpSync(join(REPO, 'src/shared/targets.json'), join(root, 'src/shared/targets.json'))
})

afterEach(() => {
  rmSync(root, { recursive: true, force: true })
})

describe('UC-049 午後の事例と午後の解説と解き方の教材を配る前に教材の門で確かめる', () => {
  // @scenario UC-049
  it('午後の事例を教材の門にかけて通ったことと見た事例の数とそろっていない回の警告を受け取り、続けて午後の解説と解き方の教材を門にかけて通ったことと見た数を受け取る', () => {
    const pm = join(root, REQUEST.data, 'pm')
    const cases = readdirSync(join(pm, 'cases')).filter((n) => n.endsWith('.json')).length
    const explanations = readdirSync(join(pm, 'explanations')).filter((n) => n.endsWith('.json')).length
    const guides = readdirSync(join(pm, 'guides')).filter((n) => n.endsWith('.json')).length
    const rounds = new Set(readdirSync(join(pm, 'cases')).map((n) => n.split('_')[0]))

    const casesGate = gate('check_pm_cases.py', REQUEST)
    const caseResult = casesGate.result
    expect(caseResult, `事例の門の結果が標準出力の最後の行に無い: ${casesGate.out}`).not.toBeNull()
    if (!caseResult) return
    expect(caseResult.stops, `事例の門で止める理由が当たった: ${JSON.stringify(caseResult.stops)}`).toEqual([])
    expect(caseResult.cases, '見た事例の数が午後の置き場の事例の数と違う').toBe(cases)
    const warned = (caseResult.warnings as Finding[]).filter((w) => w.kind === 'roundIncomplete')
    for (const exam of rounds) expect(warned.some((w) => w.where.includes(exam)), `そろっていない回 ${exam} の警告が無い`).toBe(true)
    expect(caseResult.exitCode, '止める理由が無いのに事例を通していない').toBe(0)
    expect(casesGate.status, '通した結果と終了の状態が食い違う').toBe(0)

    const explanationsGate = gate('check_pm_explanations.py', REQUEST)
    const explanationResult = explanationsGate.result
    expect(explanationResult, `午後の解説と解き方の教材の門の結果が標準出力の最後の行に無い: ${explanationsGate.out}`).not.toBeNull()
    if (!explanationResult) return
    expect(explanationResult.stops, `午後の解説と解き方の教材の門で止める理由が当たった: ${JSON.stringify(explanationResult.stops)}`).toEqual([])
    expect(explanationResult.explanations, '見た午後の解説の数が違う').toBe(explanations)
    expect(explanationResult.guides, '見た解き方の教材の数が違う').toBe(guides)
    expect(explanationResult.exitCode, '止める理由が無いのに午後の解説と解き方の教材を通していない').toBe(0)
    expect(explanationsGate.status, '通した結果と終了の状態が食い違う').toBe(0)
  }, 180_000)
})
