import { afterAll, describe, expect, it, vi } from 'vitest'
import { LOCAL_UC, PORTABLE_UC, type Run, classifyChecks, makeShadow, outOf, ran, removeTemps, runCasesCalls, runPortableChecks } from './UC-044_fixture.local'

vi.setConfig({ testTimeout: 600_000 })

afterAll(async () => {
  await removeTemps()
})

const KINDS = ['no-git', 'refused'] as const
const base = (rel: string) => rel.split('/').pop() ?? rel

const mismatchLines = (r: Run) => r.out.split('\n').filter((l) => l.includes('名前と中身の食い違い') || (l.includes('食い違い') && /\d/.test(l)))

function expectUnverifiable(kind: string, r: Run) {
  expect(r.status, `${kind}\n${outOf(r)}`).toBe(1)
  expect(r.out, `${kind} 追跡を確かめられない理由を示していない\n${outOf(r)}`).toContain('追跡')
  expect(mismatchLines(r), `${kind} 追跡を確かめられないことを、名前と中身の食い違いとして示した\n${outOf(r)}`).toEqual([])
}

describe('UC-044 手元に依らない検査を共有の置き場で回し、手元に依る検査を手元の入口に受け持たせる', () => {
  describe('置き場がリポジトリの追跡する物を確かめられないとき、確かめられない理由を示して、どのテストも回さずに失敗で終える（REQ-682）', () => {
    // @covers REQ-682#classify-unverifiable-fails
    it('検査の振り分けを確かめると、確かめられない理由を示して失敗で終え、テストのファイルと UC の振り分けを示さない', () => {
      for (const kind of KINDS) {
        const s = makeShadow()
        s.unverifiable(kind)
        const r = classifyChecks(s)
        expectUnverifiable(kind, r)
        for (const name of [base(s.portableTest), base(s.localTest), PORTABLE_UC, LOCAL_UC])
          expect(r.out, `${kind} 「${name}」の振り分けを示した\n${outOf(r)}`).not.toContain(name)
      }
    })

    // @covers REQ-682#portable-unverifiable-none-ran
    it('手元に依らない検査を回すと、確かめられない理由を示し、どのテストも契約の実例も回さずに失敗で終える', () => {
      for (const kind of KINDS) {
        const s = makeShadow()
        s.unverifiable(kind)
        const r = runPortableChecks(s)
        expectUnverifiable(kind, r)
        for (const mark of ['portable', 'local', 'local-fixture']) expect(ran(s, mark), `${kind} テスト（${mark}）が回った`).toBe(false)
        expect(runCasesCalls(s), `${kind} 契約の実例を回した`).toEqual([])
      }
    })

    // @covers REQ-682#work-tree-root-passes
    it('置き場が git の作業ツリーの根で、git が索引を読み出せれば、この確かめでは失敗にしない', () => {
      const s = makeShadow()
      const classified = classifyChecks(s)
      expect(classified.status, `振り分け\n${outOf(classified)}`).toBe(0)
      const portable = runPortableChecks(s)
      expect(portable.status, `手元に依らない検査\n${outOf(portable)}`).toBe(0)
      expect(ran(s, 'portable'), '手元に依らないテストが回っていない').toBe(true)
    })
  })
})
