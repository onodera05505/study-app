import { afterAll, describe, expect, it } from 'vitest'
import { crashed, removeTemps, shadow } from '../server/UC-040_fixture'

afterAll(removeTemps)

describe('UC-040 届いたフィードバックを取り出し、処理の状態を付ける', () => {
  // @scenario UC-040
  it('運用者が未処理のフィードバックを取り出し、直したものに処理の状態と注記を付け、未処理の件数を確かめる', () => {
    const s = shadow()
    s.put('mkt', [
      { id: 'fb-scn-1', body: '次へと戻るの場所が分かりにくい' },
      { id: 'fb-scn-2', body: '図の文字が小さい' },
    ])

    const fetched = s.run(['fetch', 'mkt'])
    expect(crashed(fetched), fetched.out).toBe(false)
    expect(fetched.status, fetched.out).toBe(0)
    expect(fetched.stdout).toContain('次へと戻るの場所が分かりにくい')
    expect(Object.values(s.inbox('mkt')).join('\n')).toContain('fb-scn-1')

    const marked = s.run(['mark', 'mkt', 'fb-scn-1', '--status', 'done', '--note', '次へと戻るを大きくした'])
    expect(marked.status, marked.out).toBe(0)
    const rows = Object.fromEntries(s.rows('mkt').map((x) => [x.id, x]))
    expect(rows['fb-scn-1']).toMatchObject({ status: 'done', note: '次へと戻るを大きくした' })
    expect(rows['fb-scn-2'].status).toBe('new')

    const summary = s.run(['summary'])
    expect(summary.status, summary.out).toBe(0)
    const lines = summary.stdout.split('\n').filter((l) => l.trim() !== '')
    expect(lines).toHaveLength(1)
    expect(lines[0]).toMatch(/mkt\D{0,4}1(?!\d)|(?<!\d)1\D{0,6}mkt/)
  }, 120_000)
})
