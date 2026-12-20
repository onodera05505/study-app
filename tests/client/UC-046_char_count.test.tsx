// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { CASE, S2, closeScreen, enterAnswering, inputOf, leafBox, openCaseScreen, resetStorage, squash, stubBackend, type } from './UC-046_fixture'

const PROMPT = CASE.items.find((i) => i.id === S2)!.prompt!
const countText = () => squash(leafBox(S2).textContent).replace(squash(PROMPT), '')

beforeEach(() => {
  resetStorage()
  stubBackend()
})

afterEach(closeScreen)

describe('UC-046 字数の指定のある設問の葉の字数', () => {
  // @covers REQ-737#count-with-limit
  it('字数の指定のある設問の葉では、書いた字数が指定の字数とともに示され、書くたびに字数が変わる', async () => {
    await openCaseScreen()
    await enterAnswering()
    await type(S2, 'あいうえお')
    const five = countText()
    expect(five, '指定の字数が示されていない').toContain('30')
    expect(five, '書いた字数が示されていない').toMatch(/(^|\D)5(\D|$)/)
    await type(S2, 'あいうえおかきくけこさしす')
    const thirteen = countText()
    expect(thirteen, '書き足しても字数が変わらない').toMatch(/(^|\D)13(\D|$)/)
    expect(thirteen).toContain('30')
  })

  // @covers REQ-737#over-limit-allowed
  it('指定の字数を超えても書き続けられ、超えたことが分かる', async () => {
    await openCaseScreen()
    await enterAnswering()
    await type(S2, 'あいうえお')
    const within = leafBox(S2)
    const withinMarked = within.querySelector('[aria-invalid="true"], [role="alert"]') !== null || /超/.test(countText())
    const over = 'あ'.repeat(35)
    await type(S2, over)
    expect(inputOf(S2).value, '指定の字数を超えた所で切られた').toBe(over)
    expect(countText(), '超えた字数が示されていない').toMatch(/(^|\D)35(\D|$)/)
    const box = leafBox(S2)
    const overMarked = box.querySelector('[aria-invalid="true"], [role="alert"]') !== null || /超/.test(countText())
    expect(withinMarked, '指定の内でも超えた印が出ている').toBe(false)
    expect(overMarked, '指定を超えたことが分からない').toBe(true)
  })
})
