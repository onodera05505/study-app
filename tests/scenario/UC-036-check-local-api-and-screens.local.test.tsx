import { existsSync, readdirSync } from 'node:fs'
import { afterAll, describe, expect, it } from 'vitest'
import { auditScreens, checkApi, checkPortalApi, crashed, removeTemps, toolShadow } from '../server/UC-036_fixture.local'

afterAll(async () => {
  await removeTemps()
})

describe('UC-036 配る前に手元の配備に API と画面を当てる', () => {
  // @scenario UC-036
  it('運用者が学びとまなびばの API の検査と画面の採取を回すと、食い違いが無く、画面の写しの一覧が書き出される', async () => {
    const shadow = toolShadow()

    const api = await checkApi(shadow, 'ip')
    expect(crashed(api), api.out).toBe(false)
    expect(api.status, `学びの API の検査で食い違いが挙がった: ${api.out.slice(-4000)}`).toBe(0)

    const portal = await checkPortalApi(shadow)
    expect(crashed(portal), portal.out).toBe(false)
    expect(portal.status, `まなびばの API の検査で食い違いが挙がった: ${portal.out.slice(-4000)}`).toBe(0)

    const out = shadow.path('screens')
    const screens = await auditScreens(shadow, ['ip', '--out', out, '--limit', '2'])
    expect(crashed(screens), screens.out).toBe(false)
    expect(screens.status, screens.out.slice(-4000)).toBe(0)

    expect(existsSync(out), '写しの書き出し先が無い').toBe(true)
    const files = readdirSync(out)
    expect(files.filter((n) => n.endsWith('.png')).length, '撮れた写しが無い').toBeGreaterThan(0)
    expect(files.filter((n) => n.endsWith('.json')).length, '写しの一覧が無い').toBeGreaterThan(0)
  }, 1_800_000)
})
