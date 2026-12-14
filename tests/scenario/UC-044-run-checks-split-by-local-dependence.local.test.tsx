import { afterAll, describe, expect, it } from 'vitest'
import { RECORD_GATE, makeShadow, removeTemps, runPortableChecks } from '../server/UC-044_fixture.local'


afterAll(async () => {
  await removeTemps()
})

describe('UC-044 手元に依らない検査を共有の置き場で回し、手元に依る検査を手元の入口に受け持たせる', () => {
  // @scenario UC-044
  it('変更を共有の置き場に出すと、手元に依らない検査がすべて通り、手元の入口が受け持つテストのファイル・契約の実例の UC・実行の記録の門の名前が示される', () => {
    const shadow = makeShadow()
    const r = runPortableChecks(shadow)
    expect(r.status, r.out).toBe(0)
    expect(r.out, '手元だけのテストのファイルの名前が示されていない').toContain(shadow.localTest)
    expect(r.out, '手元だけの UC の名前が示されていない').toContain(shadow.localUc)
    expect(r.out, '実行の記録の門の名前が示されていない').toContain(RECORD_GATE)
  }, 600_000)
})
