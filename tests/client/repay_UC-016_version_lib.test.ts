// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

type Stamp = { build: string; at: string }

const A: Stamp = { build: 'abc1234', at: '2026-09-28T00:00:00Z' }
const B: Stamp = { build: 'def5678', at: '2026-09-28T09:00:00Z' }

type Shelf = { stamp: Stamp | null; body?: () => unknown }
function stubFetch(shelf: Shelf): { calls: () => number } {
  let n = 0
  vi.stubGlobal('fetch', async () => {
    n++
    if (shelf.body) return { ok: true, status: 200, json: shelf.body }
    if (!shelf.stamp) return { ok: false, status: 500, json: async () => ({}) }
    const s = shelf.stamp
    return { ok: true, status: 200, json: async () => s }
  })
  return { calls: () => n }
}

async function openWindow() {
  vi.resetModules()
  return await import('../../src/client/lib/version')
}

beforeEach(() => {
  localStorage.clear()
  sessionStorage.clear()
})

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('最初の印の保ち方（UC-016）', () => {
  // @covers REQ-227#keep-until-reload
  it('取り直しを重ねても最初の印は上書きされず、見比べの相手は開いたときの印のまま', async () => {
    const shelf: Shelf = { stamp: A }
    stubFetch(shelf)
    const v = await openWindow()
    expect(await v.checkForUpdate()).toBe(false)

    shelf.stamp = B
    expect(await v.checkForUpdate()).toBe(true)
    expect(await v.checkForUpdate(), '取り直した印で最初の印が上書きされている').toBe(true)
    shelf.stamp = A
    expect(await v.checkForUpdate(), '見比べの相手が開いたときの印でなくなっている').toBe(false)
  })

  // @covers REQ-232#refetch-fails-while-remembered
  it('覚えている状態で取り直しが失敗しても、合図を立てず、覚えている印は保つ', async () => {
    const shelf: Shelf = { stamp: A }
    stubFetch(shelf)
    const v = await openWindow()
    expect(await v.checkForUpdate()).toBe(false)

    shelf.stamp = null
    expect(await v.checkForUpdate(), '取り直せないのに合図を立てている').toBe(false)
    shelf.stamp = B
    expect(await v.checkForUpdate(), '取り直しの失敗で覚えていた印が消えている').toBe(true)
  })

  // @covers REQ-232#malformed-stamp
  it.each<[string, () => unknown]>([
    ['印が無い（空の本文）', async () => ({})],
    ['版を見分ける値が無い', async () => ({ at: '2026-09-28T09:00:00Z' })],
    ['版を見分ける値が文字列でない', async () => ({ build: 1234567, at: '2026-09-28T09:00:00Z' })],
    ['版を見分ける値が空文字', async () => ({ build: '', at: '2026-09-28T09:00:00Z' })],
    ['印そのものが null', async () => null],
    ['JSON として読めない', async () => { throw new SyntaxError('Unexpected token <') }],
    ['配信の時点が文字列でない', async () => ({ build: 'abc1234', at: 0 })],
    ['配信の時点が空文字', async () => ({ build: 'abc1234', at: '' })],
  ])('配信物の印が読めない形（%s）のときは印が無いものとして扱い、合図を立てない', async (_label, body) => {
    const shelf: Shelf = { stamp: A }
    stubFetch(shelf)
    const v = await openWindow()
    expect(await v.checkForUpdate()).toBe(false)

    shelf.body = body
    expect(await v.checkForUpdate(), '読めない印を新しい版として扱っている').toBe(false)
  })

  // @covers REQ-233#adopted-then-changed
  it('開いたときに取れず次に取れた印を覚えたあとは、その印と違う印で合図が立つ', async () => {
    const shelf: Shelf = { stamp: null }
    const fetched = stubFetch(shelf)
    const v = await openWindow()

    expect(await v.rememberBuild(), '取れないのに最初の印を覚えている').toBeNull()
    expect(fetched.calls(), '画面を開いたときに取りに行っていない').toBe(1)

    shelf.stamp = A
    expect(await v.checkForUpdate()).toBe(false)
    shelf.stamp = B
    expect(await v.checkForUpdate(), '覚え直した印が見比べの相手になっていない').toBe(true)
  })

  // @covers REQ-234#notice-per-window
  it('同じ利用者が 2 つ開いた窓は印を独立して覚え、片方を読み直しても他方の合図は残る', async () => {
    const shelf: Shelf = { stamp: A }
    stubFetch(shelf)
    const w1 = await openWindow()
    const w2 = await openWindow()
    expect(await w1.checkForUpdate()).toBe(false)
    expect(await w2.checkForUpdate()).toBe(false)

    shelf.stamp = B
    expect(await w1.checkForUpdate()).toBe(true)
    expect(await w2.checkForUpdate()).toBe(true)

    const w1Reloaded = await openWindow()
    expect(await w1Reloaded.checkForUpdate(), '読み直した窓が古い印を引き継いでいる').toBe(false)
    expect(await w2.checkForUpdate(), '別の窓の読み直しで合図が消えている').toBe(true)
  })
})

describe('印の見比べと最初の印の覚え方の境目（UC-016）', () => {
  // @covers REQ-231#pair-not-concatenated
  it('版を見分ける値と配信の時点をつなぐと同じ文字列になる 2 つの印も、組として違えば合図が立つ', async () => {
    const pairs: Array<[Stamp, Stamp]> = [
      [{ build: 'abc1234', at: '5Z' }, { build: 'abc12345', at: 'Z' }],
      [{ build: 'abc-1', at: '2' }, { build: 'abc', at: '1-2' }],
      [{ build: 'abc|1', at: '2' }, { build: 'abc', at: '1|2' }],
      [{ build: 'abc@1', at: '2' }, { build: 'abc', at: '1@2' }],
    ]
    for (const [first, next] of pairs) {
      const shelf: Shelf = { stamp: first }
      stubFetch(shelf)
      const v = await openWindow()
      expect(await v.checkForUpdate(), `${JSON.stringify(first)} を覚えた直後に合図が立っている`).toBe(false)
      shelf.stamp = next
      expect(await v.checkForUpdate(), `${JSON.stringify(first)} と ${JSON.stringify(next)} を同じ印とみなしている`).toBe(true)
      vi.unstubAllGlobals()
    }
  })

  // @covers REQ-233#concurrent-adoption
  it('最初の印を覚えていない状態で取り直しが重なり別々の印が返ると、先に返った印を覚え、後に返った印はそれを上書きせず見比べに回る', async () => {
    const plan: Array<{ stamp: Stamp | null; delayMs: number }> = [
      { stamp: null, delayMs: 0 },
      { stamp: B, delayMs: 40 },
      { stamp: A, delayMs: 5 },
    ]
    let n = 0
    let shelfAfterPlan: Stamp = A
    vi.stubGlobal('fetch', async () => {
      const step = plan[n++] ?? { stamp: shelfAfterPlan, delayMs: 0 }
      await new Promise((resolve) => setTimeout(resolve, step.delayMs))
      if (!step.stamp) return { ok: false, status: 500, json: async () => ({}) }
      const s = step.stamp
      return { ok: true, status: 200, json: async () => s }
    })
    const v = await openWindow()
    expect(await v.rememberBuild(), '取れないのに最初の印を覚えている').toBeNull()

    const slow = v.checkForUpdate()
    const fast = v.checkForUpdate()
    await new Promise((resolve) => setTimeout(resolve, 1))
    expect(n, '重なった取り直しが 2 回の取得になっていない（この検査は空振りになる）').toBe(3)
    expect(await fast, '先に返った印を覚えた回に合図が立っている').toBe(false)
    expect(await slow, '後に返った印が覚えた印との見比べに回っていない').toBe(true)

    shelfAfterPlan = A
    expect(await v.checkForUpdate(), '後に返った印で最初の印が上書きされている').toBe(false)
    shelfAfterPlan = B
    expect(await v.checkForUpdate()).toBe(true)
  })
})
