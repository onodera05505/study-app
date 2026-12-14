import { describe, expect, it } from 'vitest'
import { crashed, runReal } from '../server/UC-037_tool_fixture'

describe('UC-037 配備の前に、文書が現物と食い違っていないことを確かめる', () => {
  // @scenario UC-037
  it('運用者が文書の検査を回すと、文書と記録が現物と一致したことが示され、配備に進める', () => {
    const r = runReal('check_docs.py')
    expect(crashed(r), r.out).toBe(false)
    expect(r.status, r.out).toBe(0)
    expect(r.stdout.trim().length, '一致したことが示されていない').toBeGreaterThan(0)
  }, 300_000)
})
