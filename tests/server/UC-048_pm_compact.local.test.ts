import { readFileSync } from 'node:fs'
import { afterAll, describe, expect, it, vi } from 'vitest'
import { crashed, removeTemps, shadow41, type Run, type Shadow41 } from './UC-041_fixture.local'
import {
  casesOf, compactCounts, imageStats, makePng, pixelOf, placeCases, placeCompactFixture, sawtoothBookletPdf, toolError,
  type ImageSpec,
} from './UC-048_fixture.local'

vi.setConfig({ testTimeout: 240_000 })
afterAll(removeTemps)

const EXAM = '2025r07a'
const DATA = 'data/ap'
const DIR = 'public/figures/ap/pm'

const ok = (r: Run) => {
  expect(crashed(r), r.out.slice(-800)).toBe(false)
  expect(r.code, r.out.slice(-800)).toBe(0)
}
const refused = (r: Run, code: string) => {
  expect(crashed(r), `名前の無い例外で止まった: ${r.out.slice(-600)}`).toBe(false)
  expect(r.code, r.out.slice(-600)).toBe(1)
  const error = toolError(r.stdout)
  expect(error?.code, `断りの名前が ${code} でない: ${r.stdout.slice(-400)}`).toBe(code)
  expect((error?.reason ?? '').length, '理由が空').toBeGreaterThan(0)
  return error?.reason ?? ''
}
const counts = (r: Run) => {
  const c = compactCounts(r.stdout)
  expect(typeof c?.compacted === 'number' && typeof c?.kept === 'number', `軽くした数と元のまま残した数が無い: ${r.stdout.slice(-400)}`).toBe(true)
  return { compacted: c?.compacted ?? -1, kept: c?.kept ?? -1 }
}
const bytes = (s: Shadow41, rel: string): Uint8Array => new Uint8Array(readFileSync(s.path(rel)))
const same = (a: Uint8Array, b: Uint8Array) => a.length === b.length && a.every((v, i) => v === b[i])
const snapshot = (s: Shadow41, dir: string) => Object.fromEntries(s.list(dir).map((f) => [f, bytes(s, `${dir}/${f}`)]))

const GRAY: ImageSpec = { kind: 'grayRamp', width: 256, height: 32 }
const COLORED: ImageSpec = { kind: 'noisyBands', width: 160, height: 40 }
const SCATTERED: ImageSpec = { kind: 'scattered', width: 128, height: 128 }
const TWO_TONE: ImageSpec = { kind: 'twoTone', width: 64, height: 64 }

const withImages = (images: Record<string, ImageSpec>, dir = DIR) => {
  const s = shadow41(['ap'])
  for (const [name, spec] of Object.entries(images)) makePng(s.path(`${dir}/${name}`), spec)
  const before = snapshot(s, dir)
  return { s, before, run: (args: string[] = ['--data', DATA, '--dir', dir]) => s.run('compact_pm_figures.py', args) }
}

const grayLevelsOfTool = async () => {
  const { s, run } = withImages({ 'ramp.png': GRAY })
  ok(await run())
  const after = imageStats(s.path(`${DIR}/ramp.png`))
  expect(after.gray, '仕込み: 灰色の画像が灰色でなくなった').toBe(true)
  expect(after.levels, '仕込み: 灰色の画像の階調が絞られていない').toBeLessThan(256)
  return after.levels
}

describe('UC-048 午後の回を取り込み、事例・解答例・事例の図表・束をそろえる', () => {
  describe('書き出す事例の図表の画像を、縦横の画素数を変えずに色の数を絞った PNG にする（REQ-760）', () => {
    // @covers REQ-760#gray-reduced
    it('すべての画素が灰色で 256 階調を持つ画像を、256 より少ない階調の灰色だけの PNG にし、元のファイルより小さくする', async () => {
      const { s, before, run } = withImages({ 'ramp.png': GRAY })
      const original = imageStats(s.path(`${DIR}/ramp.png`))
      expect(original.gray && original.levels === 256, `仕込み: 元の画像が 256 階調の灰色でない: ${JSON.stringify(original)}`).toBe(true)
      ok(await run())
      const after = imageStats(s.path(`${DIR}/ramp.png`))
      expect(after.gray, `灰色だけの画像にならない: ${JSON.stringify(after)}`).toBe(true)
      expect(after.levels, `階調が絞られていない: ${JSON.stringify(after)}`).toBeLessThan(256)
      expect(bytes(s, `${DIR}/ramp.png`).length, '元の画像のファイルより小さくない').toBeLessThan(before['ramp.png'].length)
    })

    // @covers REQ-760#colored-reduced
    it('色のある画素を含み、近い色が多い画像を、元より少ない色の PNG にし、色を残す', async () => {
      const { s, before, run } = withImages({ 'bands.png': COLORED })
      const original = imageStats(s.path(`${DIR}/bands.png`))
      expect(original.gray, '仕込み: 元の画像が色を含まない').toBe(false)
      ok(await run())
      const after = imageStats(s.path(`${DIR}/bands.png`))
      expect(same(bytes(s, `${DIR}/bands.png`), before['bands.png']), '画像を書き直していない').toBe(false)
      expect(after.gray, '色を失った').toBe(false)
      expect(after.colors, `色の数が絞られていない: ${original.colors} → ${after.colors}`).toBeLessThan(original.colors)
      expect(after.colors).toBeLessThanOrEqual(256)
    })

    // @covers REQ-760#one-colored-pixel
    it('近い灰色の多い画像の 1 画素だけが色を持つと、灰色だけに絞らず、その画素の色を残したまま、色のある画像と同じ色の数以下に絞る', async () => {
      const spec: ImageSpec = { kind: 'grayBands', width: 160, height: 40, colored: [[10, 10, [220, 30, 30]]] }
      const { s, before, run } = withImages({ 'one.png': spec, 'bands.png': COLORED })
      expect(imageStats(s.path(`${DIR}/one.png`)).gray, '仕込み: 元の画像が色を含まない').toBe(false)
      const bandsColors = imageStats(s.path(`${DIR}/bands.png`)).colors
      ok(await run())
      const colorsOfTool = imageStats(s.path(`${DIR}/bands.png`)).colors
      expect(colorsOfTool, '仕込み: 色のある画像の色が絞られていない').toBeLessThan(bandsColors)
      expect(same(bytes(s, `${DIR}/one.png`), before['one.png']), '画像を書き直していない').toBe(false)
      const after = imageStats(s.path(`${DIR}/one.png`))
      expect(after.gray, '色を持つ画素を灰色にした').toBe(false)
      expect(after.colors, `色の数が色のある画像の絞る数を越える: ${after.colors} > ${colorsOfTool}`).toBeLessThanOrEqual(colorsOfTool)
      const [r, g, b] = pixelOf(s.path(`${DIR}/one.png`), 10, 10)
      expect(r !== g || g !== b, `色を持つ画素が灰色になった: ${[r, g, b].join(',')}`).toBe(true)
      expect(r > g && r > b, `色を持つ画素の色が変わった: ${[r, g, b].join(',')}`).toBe(true)
    })

    // @covers REQ-760#pixel-size-kept
    it('縦横の画素数が奇数の灰色の画像と色のある画像を絞っても、縦横の画素数は元と同じ', async () => {
      const images: Record<string, ImageSpec> = {
        'gray.png': { kind: 'grayRamp', width: 301, height: 77 },
        'color.png': { kind: 'noisyBands', width: 203, height: 61 },
      }
      const { s, before, run } = withImages(images)
      ok(await run())
      for (const [name, spec] of Object.entries(images)) {
        expect(same(bytes(s, `${DIR}/${name}`), before[name]), `${name} を書き直していない`).toBe(false)
        const after = imageStats(s.path(`${DIR}/${name}`))
        expect({ width: after.width, height: after.height }, name).toEqual({ width: spec.width, height: spec.height })
      }
    })

    // @covers REQ-760#cropped-reduced
    it('切り出しが書き出す事例の図表の画像も、灰色だけで、階調が軽くする道具の絞る数以下', async () => {
      const levels = await grayLevelsOfTool()
      const s = shadow41(['ap'])
      placeCases(s, DATA, casesOf('extracted'))
      sawtoothBookletPdf(s.path(`${DATA}/pm/pdfs/${EXAM}_ap_pm_qs.pdf`), 5)
      ok(await s.run('crop_pm_figures.py', [EXAM, '--data', DATA, '--dpi', '72']))
      const files = s.list(DIR).filter((f) => f.endsWith('.png'))
      expect(files.length, '切り出した画像が無い').toBeGreaterThan(0)
      for (const f of files) {
        const st = imageStats(s.path(`${DIR}/${f}`))
        expect(st.gray, `${f} が灰色だけでない`).toBe(true)
        expect(st.levels, `${f} の階調が絞られていない: ${st.levels} > ${levels}`).toBeLessThanOrEqual(levels)
      }
    })
  })

  describe('色を絞ると元から離れすぎるか、ファイルが小さくならない画像は元のまま残す（REQ-761）', () => {
    // @covers REQ-761#over-limit-kept
    it('多くの色が散らばった画像は、元の画像のファイルの中身のまま残る', async () => {
      const { s, before, run } = withImages({ 'scattered.png': SCATTERED })
      ok(await run())
      expect(same(bytes(s, `${DIR}/scattered.png`), before['scattered.png']), '散らばった色の画像を書き換えた').toBe(true)
    })

    // @covers REQ-761#not-smaller-kept
    it('既に 2 色で書かれた画像は、元の画像のファイルの中身のまま残る', async () => {
      const { s, before, run } = withImages({ 'two.png': TWO_TONE })
      ok(await run())
      expect(same(bytes(s, `${DIR}/two.png`), before['two.png']), '2 色の画像を書き換えた').toBe(true)
    })
  })

  describe('画像の置き場の直下の PNG をすべて同じ決まりで書き直し、軽くした数と元のまま残した数を返す（REQ-762）', () => {
    // @covers REQ-762#all-png-rewritten
    it('灰色・色のある・散らばった・2 色の画像の置き場で、絞れる 2 つを軽くし、残す 2 つの中身を変えず、数の和が PNG の数になる', async () => {
      const s = shadow41(['ap'])
      placeCompactFixture(s, 'pm_compact', DIR)
      makePng(s.path(`${DIR}/two.png`), TWO_TONE)
      const before = snapshot(s, DIR)
      const r = await s.run('compact_pm_figures.py', ['--data', DATA, '--dir', DIR])
      ok(r)
      const changed = Object.keys(before).filter((f) => !same(bytes(s, `${DIR}/${f}`), before[f]))
      expect(changed.sort()).toEqual(['2025r07a-pm01-fig1.png', '2025r07a-pm02-fig1.png'])
      const c = counts(r)
      expect(c).toEqual({ compacted: 2, kept: 2 })
      expect(c.compacted + c.kept).toBe(Object.keys(before).length)
    })

    // @covers REQ-762#images-only
    it('学びの置き場に事例のファイルも問題冊子も無くても、置き場の画像を軽くする', async () => {
      const { s, before, run } = withImages({ 'ramp.png': GRAY })
      expect(s.list(DATA), '仕込み: 学びの置き場が空でない').toEqual([])
      const r = await run()
      ok(r)
      expect(same(bytes(s, `${DIR}/ramp.png`), before['ramp.png']), '画像を書き直していない').toBe(false)
      expect(counts(r)).toEqual({ compacted: 1, kept: 0 })
    })

    // @covers REQ-762#second-run-unchanged
    it('同じ置き場に 2 回当てると、2 回目は軽くした数が 0 で、どの画像の中身も 1 回目の後と同じ', async () => {
      const { s, run } = withImages({ 'ramp.png': GRAY, 'bands.png': COLORED, 'scattered.png': SCATTERED })
      const first = await run()
      ok(first)
      expect(counts(first).compacted, '仕込み: 1 回目に軽くした画像が無い').toBeGreaterThan(0)
      const afterFirst = snapshot(s, DIR)
      const second = await run()
      ok(second)
      expect(counts(second)).toEqual({ compacted: 0, kept: 3 })
      for (const [f, b] of Object.entries(afterFirst)) expect(same(bytes(s, `${DIR}/${f}`), b), `${f} が 2 回目で変わった`).toBe(true)
    })
  })

  describe('画像の置き場が無いか空か、読めない画像があれば、どれも書き直さずに名指して止める（REQ-763）', () => {
    // @covers REQ-763#dir-missing
    it('画像の置き場が無いと NOT_FOUND で止め、その置き場を名指す', async () => {
      const s = shadow41(['ap'])
      const reason = refused(await s.run('compact_pm_figures.py', ['--data', DATA, '--dir', 'public/figures/ap/pm_missing']), 'NOT_FOUND')
      expect(reason.includes('pm_missing'), `無い置き場を名指していない: ${reason}`).toBe(true)
    })

    // @covers REQ-763#no-png
    it('置き場に PNG の画像が 1 つも無いと NOT_FOUND で止め、置き場の中身を変えない', async () => {
      const s = shadow41(['ap'])
      s.write(`${DIR}/memo.txt`, '画像ではない')
      refused(await s.run('compact_pm_figures.py', ['--data', DATA, '--dir', DIR]), 'NOT_FOUND')
      expect(s.list(DIR)).toEqual(['memo.txt'])
      expect(s.read(`${DIR}/memo.txt`)).toBe('画像ではない')
    })

    // @covers REQ-763#image-unreadable
    it('画像として読めない PNG があると INVALID_INPUT で止め、そのファイルを名指し、ほかの画像の中身を変えない', async () => {
      const { s, run } = withImages({ 'ramp.png': GRAY, 'bands.png': COLORED })
      s.write(`${DIR}/broken.png`, 'PNG ではない')
      const before = snapshot(s, DIR)
      const reason = refused(await run(), 'INVALID_INPUT')
      expect(reason.includes('broken.png'), `読めない画像を名指していない: ${reason}`).toBe(true)
      expect(s.list(DIR).sort()).toEqual(Object.keys(before).sort())
      for (const [f, b] of Object.entries(before)) expect(same(bytes(s, `${DIR}/${f}`), b), `${f} を書き換えた`).toBe(true)
    })
  })
})
