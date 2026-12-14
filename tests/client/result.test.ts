import { describe, expect, it } from 'vitest'
import { fieldPctColor, verdict } from '../../src/client/pages/Result'

describe('合否の目安の表示', () => {
  // @covers REQ-120#verdict-label
  it('合格圏と圏外で文言と色を出し分ける', () => {
    expect(verdict(true)).toEqual({ label: '合格ライン', color: 'var(--ok)' })
    expect(verdict(false)).toEqual({ label: '未達', color: 'var(--ng)' })
  })

  // @covers REQ-122#marked-when-threshold-exists
  it('分野の基準点（30%）に達していない分野を色で示す', () => {
    expect(fieldPctColor(30, 30, true)).toBe('var(--ok)')
    expect(fieldPctColor(29, 30, true)).toBe('var(--ng)')
    expect(fieldPctColor(100, 30, true)).toBe('var(--ok)')
    expect(fieldPctColor(0, 30, true)).toBe('var(--ng)')
  })

  // @covers REQ-122#not-marked-without-threshold
  it('分野ごとの基準点が無い試験では色を付けない（落ちると誤解させない）', () => {
    expect(fieldPctColor(29, 30, false)).toBeUndefined()
    expect(fieldPctColor(100, 30, false)).toBeUndefined()
  })
})
