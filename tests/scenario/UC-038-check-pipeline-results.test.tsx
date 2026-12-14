import { describe, expect, it } from 'vitest'
import { type ToolRun, crashed, runReal } from '../server/UC-037_tool_fixture'

describe('UC-038 取り込み・分類・書き直しの結果と手順書の書き換えを、機械で確かめる', () => {
  // @scenario UC-038
  it('作り手が 5 つの結果を照らすと、それぞれの結果が挙げられて終わり、次の手順へ回せる物を見分けられる', () => {
    const runs: Array<[string, ToolRun]> = [
      ['問題文で解いた結果', runReal('check_answerability.py', ['2024r06'])],
      ['教材で解いた結果', runReal('check_answerability_materials.py', ['--data', 'data/ip', '--results', 'data/ip/answerability_results'])],
      ['分類', runReal('check_classified.py', ['--data', 'data/ap'])],
      ['書き直しの落ち', runReal('check_material_coverage.py', ['--data', 'data/ip'])],
      ['手順書の書き換え', runReal('spec_inventory.py', ['scripts/prompts/write_materials.md'])],
    ]
    for (const [label, r] of runs) {
      expect(crashed(r), `${label}: ${r.out}`).toBe(false)
      expect(r.status, `${label}: ${r.out}`).toBe(0)
      expect(r.stdout.trim().length, `${label}: 結果が挙げられていない`).toBeGreaterThan(0)
    }
  }, 300_000)
})
