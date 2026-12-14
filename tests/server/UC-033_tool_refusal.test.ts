import { afterAll, describe, expect, it } from 'vitest'
import { type ToolRun, dataShadow, refusalOf, removeTemps, runTool } from './UC-033_tool_fixture'

const expectRefusal = (run: ToolRun, code: string, label: string) => {
  expect(run.code, `${label}: 終了の状態が 0`).not.toBe(0)
  const refusal = refusalOf(run.stdout)
  expect(refusal, `${label}: 標準出力に断りの形が無い:\n${run.stdout}\n${run.stderr}`).toBeDefined()
  expect(refusal?.code, `${label}: 断りの種類の名前`).toBe(code)
  expect(typeof refusal?.reason === 'string' && refusal.reason.trim() !== '', `${label}: 理由の文が無い`).toBe(true)
  return refusal?.code
}

afterAll(async () => {
  await removeTemps()
})

describe('UC-033 確定した契約の実例を実装に当て、契約どおりに応えない版を見つける', () => {
  describe('REQ-571 道具が契約の errors に当たって止まるとき、標準出力に名前と理由を出して 0 でない終了の状態で終える', () => {
    // @covers REQ-571#entry-refusal
    it('ソースの門（checkSource）: 知らない引数を渡すと INVALID_INPUT', async () => {
      expectRefusal(await runTool('check_source.py', ['--verbose']), 'INVALID_INPUT', '知らない引数 --verbose')
    })

    // @covers REQ-571#entry-refusal
    it('登録簿の門（checkRoadmapRegistry）: 学びを渡さない・登録簿に無い学びは INVALID_INPUT', async () => {
      expectRefusal(await runTool('check_roadmap_registry.py', []), 'INVALID_INPUT', '学びを渡さない')
      expectRefusal(await runTool('check_roadmap_registry.py', ['zzz']), 'INVALID_INPUT', '登録簿に無い学び zzz')
    })

    // @covers REQ-571#entry-refusal
    it('単元の構成の門（checkUnitPlans）: 登録簿に無い学びは INVALID_INPUT', async () => {
      expectRefusal(await runTool('check_unit_plans.py', ['--data', 'data/zzz']), 'INVALID_INPUT', '登録簿に無い学び data/zzz')
    })

    // @covers REQ-571#file-refusal
    it('単元の構成の門が読むシラバスが無ければ NOT_FOUND、形として読めなければ INVALID_INPUT', async () => {
      const missing = dataShadow('ip', { omit: ['syllabus.json'] })
      expectRefusal(await runTool('check_unit_plans.py', ['--data', 'data/ip'], missing), 'NOT_FOUND', 'シラバスが無い')
      const unreadable = dataShadow('ip', { replace: { 'syllabus.json': '{ JSON でない' } })
      expectRefusal(await runTool('check_unit_plans.py', ['--data', 'data/ip'], unreadable), 'INVALID_INPUT', 'シラバスが JSON として読めない')
    })

    // @covers REQ-571#same-exit-different-name
    it('単元の構成の門: 登録簿に無い学びとシラバスが無い学びは、終了の状態が同じで名前が違う', async () => {
      const unknown = await runTool('check_unit_plans.py', ['--data', 'data/zzz'])
      const missing = await runTool('check_unit_plans.py', ['--data', 'data/ip'], dataShadow('ip', { omit: ['syllabus.json'] }))
      expect(unknown.code, '登録簿に無い学びの終了の状態').toBe(2)
      expect(missing.code, 'シラバスが無い学びの終了の状態').toBe(2)
      const a = expectRefusal(unknown, 'INVALID_INPUT', '登録簿に無い学び')
      const b = expectRefusal(missing, 'NOT_FOUND', 'シラバスが無い')
      expect(a, '終了の状態が同じ 2 つの断りの名前が同じ').not.toBe(b)
    })
  })
})
