// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  ATTEMPT_ID,
  CASE,
  CASE_ID,
  REVEAL,
  act,
  attemptOf,
  closeScreen,
  enterAnswering,
  hostEl,
  nameOf,
  openCaseScreen,
  press,
  resetStorage,
  settle,
  stubBackend,
  writeDraft,
  type Backend,
} from './UC-046_fixture'

const MANY = `${CASE_ID}-s3`
const ONE = `${CASE_ID}-s4`
const MANY_CHOICES = { ア: '利用者の認証を強める', イ: '通信路を暗号化する', ウ: '操作の記録を残す', エ: '予備の機器を置く' }
const ONE_CHOICES = { ア: '毎日一回', イ: '毎週一回', ウ: '毎月一回', エ: '毎年一回' }

const CHOICE_CASE = {
  ...CASE,
  items: [
    ...CASE.items,
    { id: MANY, parentId: null, level: 1, label: '設問3', prompt: '当てはまる対策を解答群の中から全て選べ。', answerForm: 'choice', charLimit: null, choices: MANY_CHOICES, choose: 'many' },
    { id: ONE, parentId: null, level: 1, label: '設問4', prompt: '適切な頻度を解答群の中から選べ。', answerForm: 'choice', charLimit: null, choices: ONE_CHOICES, choose: 'one' },
  ],
}

const CHOICE_REVEAL = {
  ...REVEAL,
  items: [
    ...REVEAL.items,
    { itemId: MANY, answerExample: { text: 'ア，ウ', alternatives: [] }, points: [{ id: 'p1', text: '認証と記録の両方を選んでいる' }], explanation: null },
    { itemId: ONE, answerExample: { text: 'イ', alternatives: [] }, points: [{ id: 'p1', text: '頻度を選んでいる' }], explanation: null },
  ],
}

const OPTION = 'input[type="checkbox"], input[type="radio"], [role="checkbox"], [role="radio"], [role="menuitemcheckbox"], [role="menuitemradio"], button[aria-pressed]'

function optionOf(label: string): HTMLElement {
  const hits = [...hostEl().querySelectorAll<HTMLElement>(OPTION)].filter((el) => nameOf(el).includes(label))
  expect(hits.length, `解答群の「${label}」を選ぶ操作が画面に無い`).toBe(1)
  return hits[0]
}

const isChosen = (el: Element) =>
  (el instanceof HTMLInputElement && el.checked) || el.getAttribute('aria-checked') === 'true' || el.getAttribute('aria-pressed') === 'true'

const chosen = (choices: Record<string, string>) => Object.entries(choices).filter(([, label]) => isChosen(optionOf(label))).map(([mark]) => mark)

async function pick(label: string) {
  const el = optionOf(label)
  await act(async () => {
    el.click()
  })
  await settle()
}

function withChoices(initial = attemptOf()): Backend {
  const b = stubBackend(initial)
  b.case = CHOICE_CASE
  b.reveal = CHOICE_REVEAL
  return b
}

const lastAnswerOf = (b: Backend, op: 'savePmAnswers' | 'revealPmAnswers', itemId: string) => {
  const sent = b.sent(op)
  expect(sent.length, `${op} の求めが送られていない`).toBeGreaterThan(0)
  return (sent[sent.length - 1].body.answers as Array<{ itemId: string; text: string }>).find((a) => a.itemId === itemId)?.text
}

beforeEach(() => {
  resetStorage()
})

afterEach(closeScreen)

describe('UC-046 2 つ以上を選べる設問の葉', () => {
  // @covers REQ-755#many-selectable
  it('2 つ以上を選べる設問の葉では、解答群の記号を同時に 2 つ以上選べる', async () => {
    withChoices()
    await openCaseScreen()
    await enterAnswering()
    await pick(MANY_CHOICES.ア)
    await pick(MANY_CHOICES.ウ)
    expect(chosen(MANY_CHOICES), '2 つ目を選ぶと 1 つ目の選択が外れた').toEqual(['ア', 'ウ'])
    await pick(MANY_CHOICES.エ)
    expect(chosen(MANY_CHOICES), '3 つ目を選べない').toEqual(['ア', 'ウ', 'エ'])
  })

  // @covers REQ-755#joined-in-choices-order
  it('解答群の並びと違う順に選んでも、解答群の並びの順に「，」でつないだ物が、保存と答えを出す求めに午後の答えとして送られる', async () => {
    const b = withChoices()
    await openCaseScreen()
    await enterAnswering()
    await pick(MANY_CHOICES.ウ)
    await pick(MANY_CHOICES.ア)
    await press('savePmAnswers')
    expect(lastAnswerOf(b, 'savePmAnswers', MANY), '保存に送られた午後の答えが解答群の並びの順に「，」でつないだ物でない').toBe('ア，ウ')
    await press('revealPmAnswers')
    expect(lastAnswerOf(b, 'revealPmAnswers', MANY), '答えを出す求めに送られた午後の答えが解答群の並びの順に「，」でつないだ物でない').toBe('ア，ウ')
  })

  // @covers REQ-755#restored-as-selected
  it('「，」でつないだ午後の答えを保存した取り組みか答えの下書きを開くと、その記号が選ばれた状態で示される', async () => {
    withChoices(attemptOf({ savedAt: 1766200300, answers: [{ itemId: MANY, text: 'ア，ウ' }] }))
    await openCaseScreen()
    await enterAnswering()
    expect(chosen(MANY_CHOICES), '保存した午後の答えの記号が選ばれた状態で示されない').toEqual(['ア', 'ウ'])
    await closeScreen()

    resetStorage()
    withChoices(attemptOf({ savedAt: 1766200300, answers: [{ itemId: MANY, text: 'ア，ウ' }] }))
    await writeDraft({ attemptId: ATTEMPT_ID, answers: [{ itemId: MANY, text: 'イ，エ' }], savedAt: 1766200400 })
    await openCaseScreen()
    await enterAnswering()
    expect(chosen(MANY_CHOICES), '答えの下書きの記号が選ばれた状態で示されない').toEqual(['イ', 'エ'])
  })

  // @covers REQ-755#one-choice-single
  it('1 つだけを選ぶ決まりの選択の設問の葉では、記号を 1 つだけ選べる', async () => {
    const b = withChoices()
    await openCaseScreen()
    await enterAnswering()
    await pick(ONE_CHOICES.ア)
    await pick(ONE_CHOICES.イ)
    expect(chosen(ONE_CHOICES), '1 つだけを選ぶ設問の葉で 2 つ選べた').toEqual(['イ'])
    await press('savePmAnswers')
    expect(lastAnswerOf(b, 'savePmAnswers', ONE)).toBe('イ')
  })
})
