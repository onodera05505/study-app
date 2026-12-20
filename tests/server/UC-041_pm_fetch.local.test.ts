import { readFileSync } from 'node:fs'
import { afterAll, describe, expect, it, vi } from 'vitest'
import { LOCAL_NO_PROXY, apPmSite, crashed, localDistributor, makePdf, refusingProxy, removeTemps, shadow41, type Run } from './UC-041_fixture.local'

vi.setConfig({ testTimeout: 240_000 })
afterAll(removeTemps)

const ok = (r: Run) => {
  expect(crashed(r), r.out.slice(-800)).toBe(false)
  expect(r.code, r.out.slice(-800)).toBe(0)
}
const toolError = (stdout: string): { code?: string; reason?: string } | null => {
  const read = (text: string) => {
    try {
      return (JSON.parse(text) as { error?: { code?: string; reason?: string } }).error ?? null
    } catch {
      return null
    }
  }
  const lines = stdout.split('\n').filter((l) => l.trim() !== '')
  return read(stdout.trim()) ?? (lines.length > 0 ? read(lines[lines.length - 1]) : null)
}

const YEARS = { '2025r07': ['2025r07a', '2025r07h'], '2024r06': ['2024r06a', '2024r06h'] }
const pmFiles = (r: string) => [`${r}_ap_pm_ans.pdf`, `${r}_ap_pm_cmnt.pdf`, `${r}_ap_pm_qs.pdf`]

describe('UC-041 応用情報の午後の PDF を取り、午後の問題冊子をページの画像にする', () => {
  describe('午後を指定すると、年度ごとのページから午後の問題冊子・解答例・採点講評を午後の置き場に取り、午前は取らない（REQ-689）', () => {
    // @covers REQ-689#asks-public-distributor
    it('取りに行く先を指定せずに午後を指定すると、応用情報の公開のページに取りに行き、ほかの場所には行かない（囲いが断った宛先で見る）', async () => {
      const proxy = await refusingProxy()
      try {
        await shadow41().run('fetch_pdfs_ap.py', ['--exam', 'ap', '--part', 'pm', '--recent', '1', '--out', 'data/ap/pm/pdfs'], proxy.env)
        expect(proxy.refused.length, '取りに行っていない').toBeGreaterThan(0)
        expect(proxy.refused.every((u) => u.startsWith('https://www.ipa.go.jp')), `ほかの場所に行った: ${proxy.refused.join(',')}`).toBe(true)
      } finally {
        await proxy.close()
      }
    })

    // @covers REQ-689#pm-three-files
    it('偽の配布先に午後と新しい方から 2 回を指定すると、その 2 回の午後の 3 つのファイルを午後の置き場に取り、午前の PDF を取らない', async () => {
      const site = apPmSite(YEARS)
      const d = await localDistributor(site)
      try {
        const s = shadow41()
        ok(await s.run('fetch_pdfs_ap.py', ['--exam', 'ap', '--part', 'pm', '--recent', '2', '--origin', d.origin], LOCAL_NO_PROXY))
        const names = [...pmFiles('2025r07a'), ...pmFiles('2025r07h')]
        expect(s.list('data/ap/pm/pdfs')).toEqual(names)
        for (const n of names) {
          expect(Buffer.compare(readFileSync(s.path(`data/ap/pm/pdfs/${n}`)), site[`/shiken/mondai-kaiotu/att/${n}`].body as Buffer), `${n} の中身が違う`).toBe(0)
        }
        expect(s.list('data/ap/pdfs'), '午前の置き場に PDF を置いた').toEqual([])
        expect(d.requests.filter((p) => p.includes('_am_')), `午前の PDF を取りに行った: ${d.requests.join(',')}`).toEqual([])
      } finally {
        await d.close()
      }
    })

    // @covers REQ-689#pm-given-exams
    it('回を指定して午後を指定すると、その回の午後の問題冊子・解答例・採点講評だけを取る', async () => {
      const d = await localDistributor(apPmSite(YEARS))
      try {
        const s = shadow41()
        ok(await s.run('fetch_pdfs_ap.py', ['--exam', 'ap', '--part', 'pm', '--exams', '2024r06h', '--origin', d.origin, '--out', 'out/pm/pdfs'], LOCAL_NO_PROXY))
        expect(s.list('out/pm/pdfs')).toEqual(pmFiles('2024r06h'))
      } finally {
        await d.close()
      }
    })

    // @covers REQ-689#am-unchanged
    it('午後を指定しないと、偽の配布先に午後のファイルがあっても、新しい 1 回の午前の問題冊子と解答例だけを取る', async () => {
      const d = await localDistributor(apPmSite(YEARS))
      try {
        const s = shadow41()
        ok(await s.run('fetch_pdfs_ap.py', ['--exam', 'ap', '--recent', '1', '--origin', d.origin, '--out', 'out/pdfs'], LOCAL_NO_PROXY))
        expect(s.list('out/pdfs')).toEqual(['2025r07a_ap_am_ans.pdf', '2025r07a_ap_am_qs.pdf'])
        expect(d.requests.filter((p) => p.includes('_pm_')), `午後の PDF を取りに行った: ${d.requests.join(',')}`).toEqual([])
        expect(s.list('data/ap/pm/pdfs'), '午後の置き場に PDF を置いた').toEqual([])
      } finally {
        await d.close()
      }
    })

    // @covers REQ-689#existing-not-refetched
    it('午後の置き場に既にあるファイルは取り直さず、無いファイルだけを取る', async () => {
      const d = await localDistributor(apPmSite(YEARS))
      try {
        const s = shadow41()
        s.write('out/pm/pdfs/2025r07a_ap_pm_qs.pdf', '既に取った午後の問題冊子')
        ok(await s.run('fetch_pdfs_ap.py', ['--exam', 'ap', '--part', 'pm', '--exams', '2025r07a', '--origin', d.origin, '--out', 'out/pm/pdfs'], LOCAL_NO_PROXY))
        expect(d.requests.some((p) => p.endsWith('/2025r07a_ap_pm_qs.pdf')), '既にあるファイルを取り直した').toBe(false)
        expect(s.read('out/pm/pdfs/2025r07a_ap_pm_qs.pdf')).toBe('既に取った午後の問題冊子')
        expect(s.list('out/pm/pdfs')).toEqual(pmFiles('2025r07a'))
      } finally {
        await d.close()
      }
    })
  })

  describe('基本情報に午後を指定すると、何も取りに行かずに理由を示して断る（REQ-690）', () => {
    // @covers REQ-690#fe-pm-refused
    it('基本情報に午後を指定すると INVALID_INPUT で断り、偽の配布先に何も問い合わせず、書き出し先に何も置かない', async () => {
      const d = await localDistributor(apPmSite({ '2025r07': ['2025r07a'] }, 'fe'))
      try {
        const s = shadow41()
        const r = await s.run('fetch_pdfs_ap.py', ['--exam', 'fe', '--part', 'pm', '--recent', '1', '--origin', d.origin, '--out', 'out/fe/pm/pdfs'], LOCAL_NO_PROXY)
        expect(crashed(r), r.out.slice(-600)).toBe(false)
        expect(r.code, r.out.slice(-600)).toBe(1)
        const error = toolError(r.stdout)
        expect(error?.code, `断りの名前が無い: ${r.stdout.slice(-400)}`).toBe('INVALID_INPUT')
        expect((error?.reason ?? '').length, '理由が空').toBeGreaterThan(0)
        expect(d.requests, '偽の配布先に問い合わせた').toEqual([])
        expect(s.list('out/fe/pm/pdfs')).toEqual([])
        expect(s.list('data/fe/pm/pdfs')).toEqual([])
      } finally {
        await d.close()
      }
    })
  })

  describe('採点講評がまだ公開されていない回は、問題冊子と解答例を取り、無い採点講評を名指して成功で終える（REQ-752）', () => {
    const fetchWithout = async () => {
      const d = await localDistributor(apPmSite(YEARS, 'ap', ['2025r07h']))
      try {
        const s = shadow41()
        const r = await s.run('fetch_pdfs_ap.py', ['--exam', 'ap', '--part', 'pm', '--exams', '2025r07h', '2025r07a', '--origin', d.origin, '--out', 'out/pm/pdfs'], LOCAL_NO_PROXY)
        return { s, r }
      } finally {
        await d.close()
      }
    }

    // @covers REQ-752#review-not-yet-published
    it('採点講評の無い回は、午後の問題冊子と解答例を取り、無い採点講評のファイルの名前を出力に挙げ、終了の状態 0 で終える', async () => {
      const { s, r } = await fetchWithout()
      ok(r)
      const got = s.list('out/pm/pdfs')
      expect(got.includes('2025r07h_ap_pm_qs.pdf') && got.includes('2025r07h_ap_pm_ans.pdf'), `問題冊子か解答例が無い: ${got.join(',')}`).toBe(true)
      expect(got.includes('2025r07h_ap_pm_cmnt.pdf'), '無い採点講評のファイルを置いた').toBe(false)
      expect(r.out.includes('2025r07h_ap_pm_cmnt.pdf'), `無い採点講評を名指していない: ${r.out.slice(-600)}`).toBe(true)
    })

    // @covers REQ-752#other-rounds-unaffected
    it('同じ指定の中の採点講評のある回は、午後の 3 つのファイルを取る', async () => {
      const { s, r } = await fetchWithout()
      ok(r)
      const got = s.list('out/pm/pdfs').filter((n) => n.startsWith('2025r07a_'))
      expect(got).toEqual(pmFiles('2025r07a'))
    })
  })

  describe('回と午後を指定すると、午後の問題冊子の各ページを午後のページ画像の置き場に書き出す（REQ-691）', () => {
    const booklets = () => {
      const s = shadow41()
      makePdf(s.path('data/ap/pdfs/2024r06a_ap_am_qs.pdf'), [['午前 1'], ['午前 2']])
      makePdf(s.path('data/ap/pm/pdfs/2024r06a_ap_pm_qs.pdf'), [['午後 1'], ['午後 2'], ['午後 3'], ['午後 4']])
      return s
    }
    const pngs = (s: ReturnType<typeof shadow41>, rel: string) => s.list(rel).filter((f) => f.endsWith('.png'))

    // @covers REQ-691#pm-each-page
    it('午後を指定すると、午後の問題冊子の 4 ページを 1 枚ずつ午後のページ画像の置き場に書き出し、午前の問題冊子のページを書き出さない', async () => {
      const s = booklets()
      ok(await s.run('render_pages.py', ['2024r06a', '--data', 'data/ap', '--part', 'pm', '--dpi', '72']))
      expect(pngs(s, 'data/ap/pm/pages/2024r06a').length).toBe(4)
      expect(pngs(s, 'data/ap/pages/2024r06a'), '午前の問題冊子を画像にした').toEqual([])
    })

    // @covers REQ-691#am-unchanged
    it('午後を指定しないと、午後の問題冊子が同じ回にあっても午前の問題冊子の 2 ページを書き出す', async () => {
      const s = booklets()
      ok(await s.run('render_pages.py', ['2024r06a', '--data', 'data/ap', '--dpi', '72']))
      expect(pngs(s, 'data/ap/pages/2024r06a').length).toBe(2)
      expect(pngs(s, 'data/ap/pm/pages/2024r06a'), '午後の問題冊子を画像にした').toEqual([])
    })
  })
})
