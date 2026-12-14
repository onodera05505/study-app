import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import {
  type ContractRunResult,
  type Witness,
  RUN_TIMEOUT_S,
  contractRun,
  explainNotPassed,
  keyOf,
  limitMsFor,
  openWitness,
  ownedFixedExamples,
  removeTemps,
  tailOf,
} from '../server/UC-033_fixture.local'

const LIMIT_MS = limitMsFor(RUN_TIMEOUT_S)

let witness: Witness
let run: ContractRunResult
let sent: string[]

beforeAll(async () => {
  witness = await openWitness()
  run = await contractRun(['--json', '--timeout', String(RUN_TIMEOUT_S)], { env: witness.env, limitMs: LIMIT_MS })
  sent = witness.sent()
}, LIMIT_MS + 30_000)

afterAll(async () => {
  await witness?.close()
  await removeTemps()
})

describe('UC-033 確定した契約の実例を実装に当て、契約どおりに応えない版を見つける', () => {
  // @scenario UC-033
  it('確かめを回すと、確定した契約の自分の持ち物の操作の実例がすべて実装に渡されて合い、外には何も送られない', () => {
    expect(run.code, `確かめが時間の上限（${LIMIT_MS / 1000} 秒）までに終わらなかった`).not.toBe(-1)
    expect(run.results, `--json の結果が読めない（終了 ${run.code}）:\n${tailOf(run)}`).not.toBeNull()

    const expected = ownedFixedExamples().map(keyOf).sort()
    const got = (run.results ?? []).map(keyOf).sort()
    expect(got, '渡された実例が、確定した契約の自分の持ち物の操作の実例と一致しない').toEqual(expected)

    const notPassedVerdicts = (run.results ?? []).filter((r) => r.verdict !== 'pass')
    const notPassed = notPassedVerdicts.map((r) => `${r.verdict} ${keyOf(r)} ${r.detail ?? ''}`)
    expect(notPassed, explainNotPassed(run, notPassedVerdicts)).toEqual([])
    expect(run.summary).toEqual({ pass: expected.length, fail: 0, skip: 0 })
    expect(run.code, tailOf(run)).toBe(0)

    expect(sent, '手元の外へ送られかけた').toEqual([])
  })
})
