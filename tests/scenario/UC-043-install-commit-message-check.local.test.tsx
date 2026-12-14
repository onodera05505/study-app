import { afterAll, describe, expect, it } from 'vitest'
import { HOOKS, gitConfig, makeClone, removeTemps, runInstall } from '../server/UC-043_fixture.local'

afterAll(async () => {
  await removeTemps()
})

describe('UC-043 手元のクローンにコミットの件名の検査を入れる', () => {
  // @scenario UC-043
  it('運用者が検査を入れると、このクローンのフックの置き場がリポジトリの中の置き場に向き、向けた先が示される', () => {
    const c = makeClone()
    const r = runInstall(c)
    expect(r.status, r.out).toBe(0)
    expect(gitConfig(c, 'core.hooksPath')).toBe(HOOKS)
    expect(r.out).toContain(HOOKS)
  })
})
