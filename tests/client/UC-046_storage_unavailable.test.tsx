// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { S1A, S2, attemptOf, blockStorage, closeScreen, enterAnswering, inputOf, openCaseScreen, press, resetStorage, screenText, stubBackend, type } from './UC-046_fixture'

beforeEach(() => {
  resetStorage()
})

afterEach(closeScreen)

describe('UC-046 端末の記憶が使えないとき', () => {
  // @covers REQ-741#answer-without-storage
  it('端末の記憶に書けない・読めないときも、午後の答えを書いて保存し、答えを出せる', async () => {
    for (const kind of ['write', 'read', 'both'] as const) {
      resetStorage()
      const b = stubBackend(attemptOf())
      await openCaseScreen(undefined, () => blockStorage(kind))
      await enterAnswering()
      await type(S1A, 'WAF')
      await type(S2, 'スクリプトを動かさないため')
      expect(inputOf(S1A).value, `${kind}: 書いた午後の答えが欄から消えた`).toBe('WAF')
      await press('savePmAnswers')
      const saves = b.sent('savePmAnswers')
      expect(saves.length, `${kind}: 保存が送られていない`).toBeGreaterThan(0)
      expect(saves[saves.length - 1].body.answers).toEqual(expect.arrayContaining([{ itemId: S1A, text: 'WAF' }]))
      await press('revealPmAnswers')
      const reveals = b.sent('revealPmAnswers')
      expect(reveals.length, `${kind}: 答えを出す求めが送られていない`).toBe(1)
      expect(reveals[0].body.answers).toEqual(expect.arrayContaining([{ itemId: S1A, text: 'WAF' }, { itemId: S2, text: 'スクリプトを動かさないため' }]))
      expect(screenText(), `${kind}: 答えを出したのに解答例が示されない`).toContain('利用者のブラウザで不正なスクリプトが実行されることを防ぐため')
      await closeScreen()
    }
  })
})
