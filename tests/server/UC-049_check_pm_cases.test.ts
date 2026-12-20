import fs from 'node:fs'
import path from 'node:path'
import { afterAll, describe, expect, it, vi } from 'vitest'
import {
  CASE_1,
  CASE_2,
  CASE_3,
  EXAM,
  ROOT,
  answersFile,
  caseFile,
  checkPmCases,
  checkPmExplanations,
  cleanGateWorkspaces,
  explanationFile,
  findItem,
  findingsOf,
  gateWorkspace,
  guideFile,
  layRound,
  leavesOf,
  mentionsId,
  mentionsSymbol,
  nodesOf,
  type Finding,
  type GateWs,
  type Json,
  type Run,
} from './UC-049_fixture'

vi.setConfig({ testTimeout: 60_000 })

const REGISTRY = JSON.parse(fs.readFileSync(path.join(ROOT, 'src/shared/targets.json'), 'utf8'))
const PM_FIELDS: { code: string; required: boolean }[] = REGISTRY.ap?.pm?.fields ?? []
const REQUIRED_FIELD = PM_FIELDS.find((f) => f.required)?.code ?? 'security'
const OTHER_FIELDS = PM_FIELDS.filter((f) => !f.required).map((f) => f.code)
const fieldOf = (n: number) => (n === 1 ? REQUIRED_FIELD : OTHER_FIELDS[(n - 2) % Math.max(1, OTHER_FIELDS.length)] ?? 'strategy')

const CASE_1_FILE = caseFile(EXAM, 1)
const CASE_2_FILE = caseFile(EXAM, 2)
const CASE_3_FILE = caseFile(EXAM, 3)
const QUOTE_LENGTH = 30
const QUOTE_BODY_RUN = '情報システム部の担当者は接続の記録を調べたうえで表1の三つの対策案をまとめ経営会議に諮ることにした'
const QUOTE_PROMPT_RUN = '担当者がルータの設定を変えた後に拠点間の通信が途絶えた原因として考えられる設定の誤りを答えよ'

afterAll(() => cleanGateWorkspaces())

const allCases = () => [CASE_1_FILE, CASE_2_FILE, CASE_3_FILE]

function expectPassed(r: Run, label: string) {
  expect(r.status, `${label}: 終了の状態が 0 でない:\n${r.out}`).toBe(0)
  expect(r.json?.exitCode, `${label}: 結果の exitCode が 0 でない:\n${r.out}`).toBe(0)
  expect(r.json?.stops, `${label}: 止める理由が当たった:\n${r.out}`).toEqual([])
}

function expectStop(r: Run, kind: string, match: (f: Finding) => boolean, label: string): Finding[] {
  expect(r.status, `${label}: 止めずに終えた（終了の状態が 1 でない）:\n${r.out}`).toBe(1)
  expect(r.json?.exitCode, `${label}: 結果の exitCode が 1 でない:\n${r.out}`).toBe(1)
  const hits = findingsOf(r.json?.stops, kind)
  expect(hits.length, `${label}: ${kind} の止める理由が無い:\n${r.out}`).toBeGreaterThan(0)
  expect(hits.some(match), `${label}: ${kind} が箇所を挙げていない: ${JSON.stringify(hits)}`).toBe(true)
  for (const f of r.json.stops as Finding[]) {
    expect(typeof f.where === 'string' && f.where.length > 0, `where が空: ${JSON.stringify(f)}`).toBe(true)
    expect(typeof f.reason === 'string' && f.reason.length > 0, `reason が空: ${JSON.stringify(f)}`).toBe(true)
  }
  return hits
}

const topicIdsOf = (ws: GateWs) => new Set((ws.read('topics.json').topics as { id: number }[]).map((t) => t.id))

const noneOf = (r: Run, kind: string, label: string) => expect(findingsOf(r.json?.stops, kind), `${label}:\n${r.out}`).toEqual([])

function expectRefused(r: Run, code: string, label: string) {
  expect(r.status, `${label}: 断らずに終えた:\n${r.out}`).toBe(2)
  expect(r.json?.error?.code, `${label}: ToolError の code が ${code} でない:\n${r.out}`).toBe(code)
  expect(String(r.json?.error?.reason ?? '').length, `${label}: 理由が無い`).toBeGreaterThan(0)
  expect(r.json?.stops, `${label}: 断ったのに確かめた結果を返した`).toBeUndefined()
}

const BOTH_GATES: [string, (ws: GateWs, args?: string[]) => Run][] = [
  ['事例の門', checkPmCases],
  ['午後の解説と解き方の教材の門', checkPmExplanations],
]

function editCase(ws: GateWs, rel: string, f: (c: Json) => void): void {
  ws.edit(rel, f)
}
function editAnswers(ws: GateWs, f: (answers: Record<string, Json>) => void): void {
  ws.edit(answersFile(EXAM), (a) => f(a.answers))
}
function editExplanation(ws: GateWs, caseId: string, f: (items: Record<string, Json>) => void): void {
  ws.edit(explanationFile(caseId), (e) => f(e.items))
}
function editGuide(ws: GateWs, f: (g: Json) => void): void {
  ws.edit(guideFile(REQUIRED_FIELD), f)
}

describe('UC-049 午後の事例と解答例を教材の門で確かめる（checkPmCases）', () => {
  describe('止める理由が無ければ通し、見た数を返す（REQ-699）', () => {
    // @covers REQ-699#cases-pass
    it('止める理由に当たらない事例と解答例は終了の状態 0 で通し、見た事例の数と空の止める理由を返す', () => {
      const ws = gateWorkspace()
      const r = checkPmCases(ws)
      expectPassed(r, '止める理由の無い事例')
      expect(r.json.cases, '見た事例の数が置き場の事例の数と違う').toBe(3)
      expect(Array.isArray(r.json.warnings), '警告が結果に無い').toBe(true)
    })

    // @covers REQ-699#explanations-pass
    it('止める理由に当たらない午後の解説と解き方の教材は終了の状態 0 で通し、見た午後の解説と解き方の教材の数と引用の閾値を返す', () => {
      const ws = gateWorkspace()
      const r = checkPmExplanations(ws)
      expectPassed(r, '止める理由の無い午後の解説と解き方の教材')
      expect(r.json.explanations, '見た午後の解説のファイルの数が違う').toBe(3)
      expect(r.json.guides, '見た解き方の教材のファイルの数が違う').toBe(1)
      expect(r.json.limits, '引用の閾値が契約と違う').toEqual({ quoteLength: QUOTE_LENGTH })
    })
  })

  describe('引数・学び・事例の有無が誤っていれば、何も確かめずに断る（REQ-700）', () => {
    // @covers REQ-700#bad-arguments
    it('知らない名前の引数や値の無い引数を渡すと、どちらの門も INVALID_INPUT で断る', () => {
      for (const [name, gate] of BOTH_GATES) {
        const ws = gateWorkspace()
        expectRefused(gate(ws, ['--data', ws.data, '--unknown-argument', 'x']), 'INVALID_INPUT', `${name}: 知らない名前の引数`)
        expectRefused(gate(ws, ['--data']), 'INVALID_INPUT', `${name}: 値の無い引数`)
      }
    })

    // @covers REQ-700#unknown-learning
    it('登録簿に無い学び（置き場に事例がある）は、どちらの門も INVALID_INPUT で断る', () => {
      for (const [name, gate] of BOTH_GATES) {
        const ws = gateWorkspace('data/zzz')
        expectRefused(gate(ws), 'INVALID_INPUT', `${name}: 登録簿に無い学び`)
      }
    })

    // @covers REQ-700#no-pm-section
    it('午後の区分を持たない学び（IT パスポート）は、置き場に事例があっても、どちらの門も INVALID_INPUT で断る', () => {
      expect(REGISTRY.ip?.pm, '仕込み: IT パスポートが午後の区分を持っている').toBeUndefined()
      for (const [name, gate] of BOTH_GATES) {
        const ws = gateWorkspace('data/ip')
        expectRefused(gate(ws), 'INVALID_INPUT', `${name}: 午後の区分を持たない学び`)
      }
    })

    // @covers REQ-700#no-cases
    it('午後の置き場に事例が 1 つも無いと、どちらの門も NOT_FOUND で断る', () => {
      for (const [name, gate] of BOTH_GATES) {
        const ws = gateWorkspace()
        ws.remove('pm/cases')
        expectRefused(gate(ws), 'NOT_FOUND', `${name}: 事例が無い`)
      }
    })

    // @covers REQ-700#no-pm-section-before-no-cases
    it('午後の区分を持たず事例も無い学びは、契約の errors の順で INVALID_INPUT で断る', () => {
      for (const [name, gate] of BOTH_GATES) {
        const ws = gateWorkspace('data/ip')
        ws.remove('pm/cases')
        expectRefused(gate(ws), 'INVALID_INPUT', `${name}: 午後の区分を持たず事例も無い`)
      }
    })
  })

  describe('契約の形として読めないファイルは、そのファイルを挙げて止める（REQ-701）', () => {
    // @covers REQ-701#case-unreadable
    it('途中で途切れた事例のファイルは、unreadableFile でそのファイルを挙げて止める', () => {
      const ws = gateWorkspace()
      const text = fs.readFileSync(ws.abs(CASE_2_FILE), 'utf8')
      ws.writeText(CASE_2_FILE, text.slice(0, Math.floor(text.length / 2)))
      expectStop(checkPmCases(ws), 'unreadableFile', (f) => f.where.includes(path.basename(CASE_2_FILE)), '途切れた事例')
    })

    // @covers REQ-701#answers-unreadable
    it('鍵が設問の ID の形でない解答例のファイルは、unreadableFile でそのファイルを挙げて止める', () => {
      const ws = gateWorkspace()
      editAnswers(ws, (a) => {
        a['設問1'] = { text: '形の外れた鍵の解答例', alternatives: [] }
      })
      expectStop(checkPmCases(ws), 'unreadableFile', (f) => f.where.includes(path.basename(answersFile(EXAM))), '鍵の形が外れた解答例')
    })

    // @covers REQ-701#explanations-unreadable
    it('必須の欄（考え方）の無い午後の解説のファイルは、unreadableFile でそのファイルを挙げて止める', () => {
      const ws = gateWorkspace()
      editExplanation(ws, CASE_2, (items) => {
        delete items[`${CASE_2}-s2`].reasoning
      })
      expectStop(checkPmExplanations(ws), 'unreadableFile', (f) => f.where.includes(path.basename(explanationFile(CASE_2))), '欄の欠けた午後の解説')
    })

    // @covers REQ-701#guide-unreadable
    it('途中で途切れた解き方の教材のファイルは、unreadableFile でそのファイルを挙げて止める', () => {
      const ws = gateWorkspace()
      const rel = guideFile(REQUIRED_FIELD)
      const text = fs.readFileSync(ws.abs(rel), 'utf8')
      ws.writeText(rel, text.slice(0, Math.floor(text.length / 2)))
      expectStop(checkPmExplanations(ws), 'unreadableFile', (f) => f.where.includes(path.basename(rel)), '途切れた解き方の教材')
    })
  })

  describe('設問の葉と解答例が 1 対 1 で合わなければ止める（REQ-702）', () => {
    // @covers REQ-702#leaf-without-answer
    it('解答例の無い設問の葉は、answerMismatch でその設問の葉を挙げて止める', () => {
      const ws = gateWorkspace()
      const leaf = `${CASE_1}-s2-1`
      editAnswers(ws, (a) => {
        delete a[leaf]
      })
      expectStop(checkPmCases(ws), 'answerMismatch', (f) => mentionsId(f, leaf), '解答例の無い設問の葉')
    })

    // @covers REQ-702#answers-file-missing
    it('事例はあるが解答例のファイルが無い回は、その回のすべての設問の葉を answerMismatch で挙げて止める', () => {
      const ws = gateWorkspace()
      ws.remove(answersFile(EXAM))
      const r = checkPmCases(ws)
      const hits = expectStop(r, 'answerMismatch', () => true, '解答例のファイルが無い回')
      const leaves = allCases().flatMap((rel) => leavesOf(ws.read(rel).items).map((l) => l.id))
      for (const id of leaves) expect(hits.some((f) => mentionsId(f, id)), `設問の葉 ${id} が挙がっていない: ${JSON.stringify(hits)}`).toBe(true)
    })

    // @covers REQ-702#answer-for-inner-node
    it('子を持つ設問の ID を鍵に持つ解答例は、answerMismatch でその設問を挙げて止める', () => {
      const ws = gateWorkspace()
      const inner = `${CASE_1}-s2`
      expect(findItem(ws.read(CASE_1_FILE).items, inner).children?.length, '仕込み: 子を持つ設問でない').toBeGreaterThan(0)
      editAnswers(ws, (a) => {
        a[inner] = { text: '子を持つ設問への解答例', alternatives: [] }
      })
      expectStop(checkPmCases(ws), 'answerMismatch', (f) => mentionsId(f, inner), '子を持つ設問の解答例')
    })

    // @covers REQ-702#answer-for-unknown-item
    it('事例のファイルがある事例の ID で始まり、その事例のどこにも無い設問の ID を鍵に持つ解答例は、answerMismatch でその設問の ID を挙げて止める', () => {
      const ws = gateWorkspace()
      const ghost = `${CASE_1}-s9`
      expect(ws.exists(CASE_1_FILE), '仕込み: 問 1 の事例のファイルが無い').toBe(true)
      expect(nodesOf(ws.read(CASE_1_FILE).items).some((i) => i.id === ghost), '仕込み: 問 1 に設問 9 がある').toBe(false)
      editAnswers(ws, (a) => {
        a[ghost] = { text: '無い設問への解答例', alternatives: [] }
      })
      expectStop(checkPmCases(ws), 'answerMismatch', (f) => mentionsId(f, ghost), '無い設問の解答例')
    })

    // @covers REQ-702#answer-for-unimported-case-ignored
    it('事例のファイルが無い問番号（問 1 と問 3 だけを取り込んだ回の問 2）の解答例は、stops にも warnings にも挙げない', () => {
      const ws = gateWorkspace()
      const kept = Object.keys(ws.read(answersFile(EXAM)).answers).filter((k) => k.startsWith(`${CASE_2}-`))
      expect(kept.length, '仕込み: 問 2 の解答例が無い').toBeGreaterThan(0)
      ws.remove(CASE_2_FILE)
      const r = checkPmCases(ws)
      expectPassed(r, '取り込んでいない事例の解答例')
      const findings = [...((r.json?.stops ?? []) as Finding[]), ...((r.json?.warnings ?? []) as Finding[])]
      for (const id of kept) expect(findings.filter((f) => mentionsId(f, id)), `取り込んでいない事例の解答例 ${id} を挙げた:\n${r.out}`).toEqual([])
    })

    // @covers REQ-702#key-of-other-round
    it('回の解答例のファイルが、事例のファイルがある別の回の設問の ID を鍵に持つと、answerMismatch でその鍵を挙げて止める', () => {
      const ws = gateWorkspace()
      const other = '2024r06a'
      const foreign = `${other}-pm01-s1`
      layRound(ws, other, [1], fieldOf)
      expect(ws.read(answersFile(other)).answers[foreign], '仕込み: 別の回の解答例のファイルに自分の鍵が無い').toBeTruthy()
      editAnswers(ws, (a) => {
        a[foreign] = { text: '別の回の設問への解答例', alternatives: [] }
      })
      expectStop(checkPmCases(ws), 'answerMismatch', (f) => mentionsId(f, foreign), '別の回の鍵を持つ解答例のファイル')
    })

    // @covers REQ-702#key-of-other-round-without-cases
    it('回の解答例のファイルが、事例のファイルが 1 つも無い別の回の事例の ID で始まる鍵を持つと、answerMismatch でその鍵を挙げて止める', () => {
      const ws = gateWorkspace()
      const foreign = '2023r05a-pm02-s1'
      expect(ws.exists(caseFile('2023r05a', 2)), '仕込み: 別の回の事例のファイルがある').toBe(false)
      editAnswers(ws, (a) => {
        a[foreign] = { text: '取り込んでいない別の回の設問への解答例', alternatives: [] }
      })
      expectStop(checkPmCases(ws), 'answerMismatch', (f) => mentionsId(f, foreign), '事例の無い別の回の鍵を持つ解答例のファイル')
    })
  })

  describe('本文の空欄と空欄を埋める設問の葉が合わなければ止める（REQ-703）', () => {
    // @covers REQ-703#blank-without-leaf
    it('本文に［ c ］があり、c を埋める設問の葉が無いと、blankMismatch でその事例と記号を挙げて止める', () => {
      const ws = gateWorkspace()
      editCase(ws, CASE_1_FILE, (c) => {
        c.body += '\n\n〔追加の検討〕\n担当者は［ c ］の導入も合わせて検討した。'
      })
      expectStop(checkPmCases(ws), 'blankMismatch', (f) => mentionsId(f, CASE_1) && mentionsSymbol(f, 'c'), '設問の葉の無い空欄')
    })

    // @covers REQ-703#leaf-without-blank
    it('空欄 d を埋める設問の葉があり、本文に［ d ］が無いと、blankMismatch でその事例と記号を挙げて止める', () => {
      const ws = gateWorkspace()
      const leaf = `${CASE_1}-s1-d`
      editCase(ws, CASE_1_FILE, (c) => {
        findItem(c.items, `${CASE_1}-s1`).children!.push({ id: leaf, label: 'd', prompt: '本文中の［ d ］に入れる適切な字句を解答群の中から選べ。', answer_form: 'choice', choices: { ア: '甲', イ: '乙' } })
      })
      editAnswers(ws, (a) => {
        a[leaf] = { text: 'イ', alternatives: [] }
      })
      expectStop(checkPmCases(ws), 'blankMismatch', (f) => (mentionsId(f, CASE_1) || mentionsId(f, leaf)) && mentionsSymbol(f, 'd'), '本文に無い空欄の設問の葉')
    })

    // @covers REQ-703#blank-filled-twice
    it('同じ空欄を埋める設問の葉が 2 つあると、blankMismatch でその事例を挙げて止める', () => {
      const ws = gateWorkspace()
      const leaf = `${CASE_1}-s4-a`
      editCase(ws, CASE_1_FILE, (c) => {
        c.items.push({ id: `${CASE_1}-s4`, label: '設問4', children: [{ id: leaf, label: 'a', prompt: '本文中の［ a ］に入れる字句を答えよ。', answer_form: 'blank' }] })
      })
      editAnswers(ws, (a) => {
        a[leaf] = { text: 'IPsec を用いた VPN', alternatives: [] }
      })
      expectStop(checkPmCases(ws), 'blankMismatch', (f) => mentionsId(f, CASE_1) || mentionsId(f, leaf), '同じ空欄を埋める設問の葉が 2 つ')
    })

    // @covers REQ-703#blank-repeated-in-body
    it('本文に同じ空欄が 2 か所ある事例は止めない', () => {
      const ws = gateWorkspace()
      editCase(ws, CASE_1_FILE, (c) => {
        c.body += '\n\n〔運用の決まり〕\n社外から入るときは必ず［ a ］を経由する。'
      })
      const r = checkPmCases(ws)
      expectPassed(r, '同じ空欄が 2 か所')
      noneOf(r, 'blankMismatch', '同じ空欄が 2 か所')
    })

    // @covers REQ-703#katakana-blanks-matched
    it('本文の［ ア ］［ イ ］とカタカナの記号の空欄を埋める設問の葉が合う事例は止めず、［ ウ ］を埋める設問の葉が無いと blankMismatch で止める', () => {
      const ws = gateWorkspace()
      const program = `${CASE_3}-s9`
      editCase(ws, CASE_3_FILE, (c) => {
        c.body += '\n\n〔集計のプログラム〕\n集計の間隔を［ ア ］分とし、並べる処理の数を［ イ ］とする。'
        c.items.push({
          id: program,
          label: '設問9',
          prompt: 'プログラム中の空欄に入れる数を答えよ。',
          children: ['ア', 'イ'].map((k) => ({ id: `${program}-${k}`, label: k, answer_form: 'blank' })),
        })
      })
      editAnswers(ws, (a) => {
        a[`${program}-ア`] = { text: '5', alternatives: [] }
        a[`${program}-イ`] = { text: '4', alternatives: [] }
      })
      const matched = checkPmCases(ws)
      expectPassed(matched, 'カタカナの空欄が合う')
      noneOf(matched, 'blankMismatch', 'カタカナの空欄が合う')
      editCase(ws, CASE_3_FILE, (c) => {
        c.body += '\n集計の結果は［ ウ ］に書き出す。'
      })
      expectStop(checkPmCases(ws), 'blankMismatch', (f) => mentionsId(f, CASE_3) && mentionsSymbol(f, 'ウ'), '設問の葉の無いカタカナの空欄')
    })

    // @covers REQ-703#blank-only-in-figure
    it('本文に無く事例の図表の文字の表にだけ［ e ］があり、e を埋める設問の葉がある事例は止めない', () => {
      const ws = gateWorkspace()
      const leaf = `${CASE_1}-s1-e`
      expect(ws.read(CASE_1_FILE).body.includes('［ e ］'), '仕込み: 本文に［ e ］がある').toBe(false)
      editCase(ws, CASE_1_FILE, (c) => {
        const table = c.figures.find((f: Json) => f.id === 'tbl1')
        table.table_md += '\n| 案4 | ［ e ］を足す | 1 |'
        findItem(c.items, `${CASE_1}-s1`).children!.push({ id: leaf, label: 'e', prompt: '表1中の［ e ］に入れる適切な字句を解答群の中から選べ。', answer_form: 'choice', choices: { ア: '利用者の教育', イ: '通信の暗号化' } })
      })
      editAnswers(ws, (a) => {
        a[leaf] = { text: 'ア', alternatives: [] }
      })
      const r = checkPmCases(ws)
      expectPassed(r, '事例の図表にだけある空欄')
      noneOf(r, 'blankMismatch', '事例の図表にだけある空欄')
    })

    // @covers REQ-703#figure-blank-without-leaf
    it('事例の図表の説明に［ f ］があり、f を埋める設問の葉が無いと、blankMismatch でその事例と記号を挙げて止める', () => {
      const ws = gateWorkspace()
      expect(ws.read(CASE_1_FILE).body.includes('［ f ］'), '仕込み: 本文に［ f ］がある').toBe(false)
      editCase(ws, CASE_1_FILE, (c) => {
        const figure = c.figures.find((f: Json) => f.id === 'fig1')
        figure.description += '。経路の途中に［ f ］を置く'
      })
      expectStop(checkPmCases(ws), 'blankMismatch', (f) => mentionsId(f, CASE_1) && mentionsSymbol(f, 'f'), '事例の図表の説明の設問の葉の無い空欄')
    })
  })

  describe('本文が呼び名で指す事例の図表が無ければ止める（REQ-704）', () => {
    // @covers REQ-704#figure-label-missing
    it('本文が図2 を指し、事例の図表に図2 が無いと、figureMissing でその事例と呼び名を挙げて止める', () => {
      const ws = gateWorkspace()
      editCase(ws, CASE_1_FILE, (c) => {
        c.body += '\n\n〔今後の構成〕\n見直し後の構成は図2のとおりとする。'
      })
      expectStop(checkPmCases(ws), 'figureMissing', (f) => mentionsId(f, CASE_1) && f.where.concat(f.reason).includes('図2'), '無い図2')
      const spaced = gateWorkspace()
      editCase(spaced, CASE_1_FILE, (c) => {
        c.body += '\n\n〔今後の構成〕\n見直し後の構成は図 3のとおりとする。'
      })
      expectStop(checkPmCases(spaced), 'figureMissing', (f) => mentionsId(f, CASE_1) && /図[ 　]?3/.test(f.where.concat(f.reason)), '空白を挟んで指す無い図3')
    })

    // @covers REQ-704#table-label-missing
    it('本文が表1 を指し、事例の図表に表1 が無いと、figureMissing でその事例と呼び名を挙げて止める', () => {
      const ws = gateWorkspace()
      expect(ws.read(CASE_2_FILE).figures, '仕込み: 問2 に事例の図表がある').toEqual([])
      editCase(ws, CASE_2_FILE, (c) => {
        c.body += '\n\n〔費用の見込み〕\n配送の費用の見込みは表1のとおりである。'
      })
      expectStop(checkPmCases(ws), 'figureMissing', (f) => mentionsId(f, CASE_2) && f.where.concat(f.reason).includes('表1'), '無い表1')
    })

    // @covers REQ-704#split-figure-passes
    it('ページをまたいで同じ呼び名の図2 を 2 つ（fig2・fig2_2）持ち、本文が図2 を指す事例は止めない', () => {
      const ws = gateWorkspace()
      editCase(ws, CASE_1_FILE, (c) => {
        c.body += '\n\n〔今後の構成〕\n見直し後の構成は図2のとおりとする。'
        c.figures.push(
          { id: 'fig2', label: '図2', page: 5, box: { x0: 0.1, y0: 0.5, x1: 0.9, y1: 0.95 }, description: '見直し後の構成の図の前半' },
          { id: 'fig2_2', label: '図2', page: 6, box: { x0: 0.1, y0: 0.05, x1: 0.9, y1: 0.4 }, description: '見直し後の構成の図の後半' },
        )
      })
      const r = checkPmCases(ws)
      expectPassed(r, 'ページをまたぐ図2')
      noneOf(r, 'figureMissing', 'ページをまたぐ図2')
    })

    // @covers REQ-704#spaced-label-passes
    it('本文が「図 2」「表　1」と呼び名と数字の間に半角か全角の空白を挟んで指し、事例の図表に図2・表1 がある事例は止めない', () => {
      const ws = gateWorkspace()
      editCase(ws, CASE_1_FILE, (c) => {
        expect(c.figures.some((f: Json) => f.label === '表1'), '仕込み: 問1 に表1 が無い').toBe(true)
        c.body += '\n\n〔今後の構成〕\n見直し後の構成は図 2のとおりとし、費用は表　1の案ごとに見積もる。'
        c.figures.push({ id: 'fig2', label: '図2', page: 5, box: { x0: 0.1, y0: 0.5, x1: 0.9, y1: 0.95 }, description: '見直し後の構成の図' })
      })
      const r = checkPmCases(ws)
      expectPassed(r, '空白を挟んで指す図2・表1')
      noneOf(r, 'figureMissing', '空白を挟んで指す図2・表1')
    })
  })

  describe('記述の設問の葉に字数の指定の欄が無ければ止める（REQ-705）', () => {
    // @covers REQ-705#char-limit-absent
    it('char_limit の欄の無い記述の設問の葉は、charLimitUnread でその設問の葉を挙げて止める', () => {
      const ws = gateWorkspace()
      const leaf = `${CASE_1}-s2-1`
      editCase(ws, CASE_1_FILE, (c) => {
        delete findItem(c.items, leaf).char_limit
      })
      expectStop(checkPmCases(ws), 'charLimitUnread', (f) => mentionsId(f, leaf), '字数の指定の欄の無い記述')
    })

    // @covers REQ-705#char-limit-null-passes
    it('char_limit が null の記述の設問の葉は止めない', () => {
      const ws = gateWorkspace()
      const leaf = `${CASE_2}-s1-1`
      editCase(ws, CASE_2_FILE, (c) => {
        findItem(c.items, leaf).char_limit = null
      })
      const r = checkPmCases(ws)
      expectPassed(r, '字数の指定が null の記述')
      noneOf(r, 'charLimitUnread', '字数の指定が null の記述')
    })

    // @covers REQ-705#non-text-without-limit-passes
    it('答えの形が選択・空欄・数の設問の葉は、char_limit の欄が無くても止めない', () => {
      const ws = gateWorkspace()
      const forms = new Set(
        allCases()
          .flatMap((rel) => leavesOf(ws.read(rel).items))
          .filter((l) => l.answer_form !== 'text' && !('char_limit' in l))
          .map((l) => l.answer_form),
      )
      expect([...forms].sort(), '仕込み: 字数の指定の欄の無い選択・空欄・数の設問の葉がそろっていない').toEqual(['blank', 'choice', 'number'])
      const r = checkPmCases(ws)
      expectPassed(r, '記述でない設問の葉')
      noneOf(r, 'charLimitUnread', '記述でない設問の葉')
    })
  })

  describe('2 つ以上を選べる設問の葉が選択でないか解答群を持たなければ止める（REQ-756）', () => {
    // @covers REQ-756#many-not-choice
    it('choose が many で答えの形が記述の設問の葉は、chooseMismatch でその設問の葉を挙げて止める', () => {
      const ws = gateWorkspace()
      const leaf = `${CASE_1}-s2-1`
      editCase(ws, CASE_1_FILE, (c) => {
        const item = findItem(c.items, leaf)
        expect(item.answer_form, '仕込み: 記述の設問の葉でない').toBe('text')
        Object.assign(item, { choose: 'many' })
      })
      expectStop(checkPmCases(ws), 'chooseMismatch', (f) => mentionsId(f, leaf), '選択でない many の設問の葉')
    })

    // @covers REQ-756#many-without-choices
    it('choose が many で答えの形が選択だが choices の欄の無い設問の葉は、chooseMismatch でその設問の葉を挙げて止める', () => {
      const ws = gateWorkspace()
      const leaf = `${CASE_1}-s1-a`
      editCase(ws, CASE_1_FILE, (c) => {
        const item = findItem(c.items, leaf)
        expect(item.answer_form, '仕込み: 選択の設問の葉でない').toBe('choice')
        Object.assign(item, { choose: 'many' })
        delete item.choices
      })
      editAnswers(ws, (a) => {
        a[leaf] = { text: 'ア，ウ', alternatives: [] }
      })
      expectStop(checkPmCases(ws), 'chooseMismatch', (f) => mentionsId(f, leaf), '解答群の無い many の設問の葉')
    })

    // @covers REQ-756#many-choice-passes
    it('choose が many で答えの形が選択の、choices を持つ設問の葉は止めない', () => {
      const ws = gateWorkspace()
      const leaf = `${CASE_2}-s2`
      editCase(ws, CASE_2_FILE, (c) => {
        const item = findItem(c.items, leaf)
        expect(Object.keys(item.choices ?? {}).length, '仕込み: 解答群を持つ選択の設問の葉でない').toBeGreaterThan(1)
        Object.assign(item, { choose: 'many' })
      })
      editAnswers(ws, (a) => {
        a[leaf] = { text: 'ア，ウ', alternatives: [] }
      })
      const r = checkPmCases(ws)
      expectPassed(r, '解答群を持つ many の選択の設問の葉')
      noneOf(r, 'chooseMismatch', '解答群を持つ many の選択の設問の葉')
    })
  })

  describe('事例の午後の分野が登録簿と合わなければ止める（REQ-706）', () => {
    // @covers REQ-706#unknown-field
    it('登録簿の午後の分野に無いコードの事例は、fieldMismatch でその事例と午後の分野を挙げて止める', () => {
      const ws = gateWorkspace()
      editCase(ws, CASE_2_FILE, (c) => {
        c.field = 'no_such_field'
      })
      expectStop(checkPmCases(ws), 'fieldMismatch', (f) => mentionsId(f, CASE_2) && `${f.where} ${f.reason}`.includes('no_such_field'), '登録簿に無い午後の分野')
    })

    // @covers REQ-706#question-1-not-required-field
    it('問 1 の事例の午後の分野が必須の分野でないと、fieldMismatch でその事例を挙げて止める', () => {
      const ws = gateWorkspace()
      const other = OTHER_FIELDS[0] ?? 'strategy'
      editCase(ws, CASE_1_FILE, (c) => {
        c.field = other
      })
      expectStop(checkPmCases(ws), 'fieldMismatch', (f) => mentionsId(f, CASE_1), '問 1 が必須の分野でない')
    })

    // @covers REQ-706#required-field-elsewhere-passes
    it('問 2 以降の事例が必須の分野でも止めない', () => {
      const ws = gateWorkspace()
      editCase(ws, CASE_2_FILE, (c) => {
        c.field = REQUIRED_FIELD
      })
      const r = checkPmCases(ws)
      expectPassed(r, '問 2 が必須の分野')
      noneOf(r, 'fieldMismatch', '問 2 が必須の分野')
    })
  })

  describe('事例の出典が回・問番号・ファイルの名前と食い違えば止める（REQ-707）', () => {
    // @covers REQ-707#file-name-mismatch
    it('ファイルの名前の問番号と事例の問番号が違うと、sourceMismatch でその事例を挙げて止める', () => {
      const ws = gateWorkspace()
      const renamed = caseFile(EXAM, 4)
      fs.renameSync(ws.abs(CASE_2_FILE), ws.abs(renamed))
      expectStop(checkPmCases(ws), 'sourceMismatch', (f) => mentionsId(f, CASE_2) || f.where.includes(path.basename(renamed)), 'ファイルの名前と問番号の食い違い')
    })

    // @covers REQ-707#id-exam-mismatch
    it('事例の ID の回と事例の回が違うと、sourceMismatch でその事例を挙げて止める', () => {
      const ws = gateWorkspace()
      editCase(ws, CASE_2_FILE, (c) => {
        c.exam = '2024r06a'
      })
      expectStop(checkPmCases(ws), 'sourceMismatch', (f) => mentionsId(f, CASE_2) || f.where.includes(path.basename(CASE_2_FILE)), 'ID の回と事例の回の食い違い')
    })

    // @covers REQ-707#item-id-of-other-case
    it('別の事例の ID で始まる設問の ID は、sourceMismatch でその設問を挙げて止める', () => {
      const ws = gateWorkspace()
      const foreign = `${CASE_3}-s9`
      editCase(ws, CASE_2_FILE, (c) => {
        findItem(c.items, `${CASE_2}-s2`).id = foreign
      })
      editAnswers(ws, (a) => {
        a[foreign] = a[`${CASE_2}-s2`]
        delete a[`${CASE_2}-s2`]
      })
      expectStop(checkPmCases(ws), 'sourceMismatch', (f) => mentionsId(f, foreign), '別の事例の ID で始まる設問')
    })
  })

  describe('回の問番号がそろっていない間は止めずに警告する（REQ-753）', () => {
    // @covers REQ-753#incomplete-round-warned
    it('問 1 と問 3 だけの回と問 11 だけが無い回は、止めずに終了の状態 0 で通し、roundIncomplete の警告でその回と無い問番号を挙げる', () => {
      const ws = gateWorkspace()
      ws.remove(CASE_2_FILE)
      editAnswers(ws, (a) => {
        for (const k of Object.keys(a)) if (k.startsWith(`${CASE_2}-`)) delete a[k]
      })
      const border = '2023r05a'
      layRound(ws, border, [1, 2, 3, 4, 5, 6, 7, 8, 9, 10], fieldOf)
      const r = checkPmCases(ws)
      expectPassed(r, 'そろっていない回')
      const warnings = findingsOf(r.json.warnings, 'roundIncomplete')
      const of = (exam: string) => warnings.filter((w) => w.where.includes(exam))
      expect(of(EXAM).length, `回 ${EXAM} の警告が無い:\n${r.out}`).toBeGreaterThan(0)
      const reason = of(EXAM).map((w) => w.reason).join(' ')
      expect(reason, '無い問 2 を挙げていない').toMatch(/問2(?![0-9])/)
      expect(reason, '無い問 4〜問 11 を挙げていない').toMatch(/問4(?![0-9])/)
      expect(reason, '無い問 11 を挙げていない').toMatch(/問11/)
      expect(of(border).length, `問 11 だけが無い回 ${border} の警告が無い:\n${r.out}`).toBeGreaterThan(0)
      expect(of(border).map((w) => w.reason).join(' '), '無い問 11 を挙げていない').toMatch(/問11/)
    })

    // @covers REQ-753#complete-round-no-warning
    it('問 1 から問 11 までそろった回には警告を挙げない', () => {
      const ws = gateWorkspace()
      const complete = '2024r06a'
      layRound(ws, complete, [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11], fieldOf)
      const r = checkPmCases(ws)
      expectPassed(r, 'そろった回')
      expect(r.json.cases, '見た事例の数が違う').toBe(14)
      expect(findingsOf(r.json.warnings, 'roundIncomplete').filter((w) => w.where.includes(complete)), `そろった回に警告を挙げた:\n${r.out}`).toEqual([])
    })
  })
})

describe('UC-049 午後の解説と解き方の教材を教材の門で確かめる（checkPmExplanations）', () => {
  describe('午後の解説の行き先と読む所が事例に無ければ止める（REQ-708）', () => {
    // @covers REQ-708#file-name-not-case-id
    it('中の事例の ID が問 2 で名前が問 3 の午後の解説のファイルは、sourceMismatch でそのファイルを挙げて止める', () => {
      const ws = gateWorkspace()
      const misnamed = explanationFile(CASE_3)
      ws.remove(misnamed)
      fs.renameSync(ws.abs(explanationFile(CASE_2)), ws.abs(misnamed))
      expect(ws.read(misnamed).case_id, '仕込み: 中の事例の ID が問 2 でない').toBe(CASE_2)
      expectStop(checkPmExplanations(ws), 'sourceMismatch', (f) => f.where.includes(path.basename(misnamed)), '名前が中の事例の ID と合わない午後の解説')
    })

    // @covers REQ-708#two-files-for-one-case
    it('同じ事例の午後の解説のファイルが 2 つあると、名前が中の事例の ID と合わない方を sourceMismatch で挙げて止める', () => {
      const ws = gateWorkspace()
      const extra = `pm/explanations/${CASE_2}_old.json`
      ws.write(extra, ws.read(explanationFile(CASE_2)))
      const hits = expectStop(checkPmExplanations(ws), 'sourceMismatch', (f) => f.where.includes(path.basename(extra)), '同じ事例の午後の解説のファイルが 2 つ')
      const proper = new RegExp(`(^|[^0-9A-Za-z_-])${CASE_2}\\.json`)
      expect(hits.filter((f) => proper.test(f.where)), `名前の合う午後の解説のファイルを挙げた: ${JSON.stringify(hits)}`).toEqual([])
    })

    // @covers REQ-708#case-missing
    it('無い事例の ID の午後の解説は、targetMissing でその午後の解説を挙げて止める', () => {
      const ws = gateWorkspace()
      const ghost = `${EXAM}-pm09`
      ws.write(explanationFile(ghost), {
        case_id: ghost,
        items: { [`${ghost}-s1`]: { where_to_read: [{ heading: '事例の概要' }], reasoning: '無い事例の考え方。', points: [{ id: 'p1', text: '観点' }], pitfalls: [], topics: [] } },
      })
      expectStop(checkPmExplanations(ws), 'targetMissing', (f) => mentionsId(f, ghost) || f.where.includes(path.basename(explanationFile(ghost))), '無い事例の午後の解説')
    })

    // @covers REQ-708#key-not-leaf
    it('子を持つ設問の ID を鍵に持つ午後の解説は、targetMissing でその設問を挙げて止める', () => {
      const ws = gateWorkspace()
      const inner = `${CASE_1}-s2`
      editExplanation(ws, CASE_1, (items) => {
        items[inner] = { ...items[`${CASE_1}-s2-1`] }
      })
      expectStop(checkPmExplanations(ws), 'targetMissing', (f) => mentionsId(f, inner), '子を持つ設問の午後の解説')
    })

    // @covers REQ-708#heading-missing
    it('本文に無い〔〕の見出しを読む所に持つ午後の解説は、whereMissing でその午後の解説と見出しを挙げて止める', () => {
      const ws = gateWorkspace()
      const leaf = `${CASE_1}-s3`
      editExplanation(ws, CASE_1, (items) => {
        items[leaf].where_to_read = [{ heading: '本文に無い見出し' }]
      })
      expectStop(checkPmExplanations(ws), 'whereMissing', (f) => (mentionsId(f, leaf) || mentionsId(f, CASE_1)) && `${f.where} ${f.reason}`.includes('本文に無い見出し'), '本文に無い見出し')
    })

    // @covers REQ-708#figure-missing
    it('事例に無い事例の図表の呼び名を読む所に持つ午後の解説は、whereMissing でその午後の解説と呼び名を挙げて止める', () => {
      const ws = gateWorkspace()
      const leaf = `${CASE_2}-s2`
      editExplanation(ws, CASE_2, (items) => {
        items[leaf].where_to_read = [{ figure: '図5' }]
      })
      expectStop(checkPmExplanations(ws), 'whereMissing', (f) => (mentionsId(f, leaf) || mentionsId(f, CASE_2)) && `${f.where} ${f.reason}`.includes('図5'), '事例に無い図5')
    })
  })

  describe('午後の解説が結ぶ論点の ID が論点の一覧に無ければ止める（REQ-709）', () => {
    // @covers REQ-709#unknown-topic-id
    it('論点の一覧にも topic_ids.json にも無い ID を持つ午後の解説は、topicUnknown でその午後の解説と論点の ID を挙げて止める', () => {
      const ws = gateWorkspace()
      expect(topicIdsOf(ws).has(999999), '仕込み: 論点の一覧に 999999 がある').toBe(false)
      expect((Object.values(ws.read('topic_ids.json')) as number[]).includes(999999), '仕込み: topic_ids.json に 999999 がある').toBe(false)
      editExplanation(ws, CASE_2, (items) => {
        items[`${CASE_2}-s1-1`].topics = [999999]
      })
      expectStop(checkPmExplanations(ws), 'topicUnknown', (f) => `${f.where} ${f.reason}`.includes('999999'), '論点の一覧に無い ID')
    })

    // @covers REQ-709#merged-topic-id
    it('topic_ids.json に残り、統合で論点の一覧から消えた ID を持つ午後の解説は、topicUnknown でその論点の ID を挙げて止める', () => {
      const ws = gateWorkspace()
      const merged = 210
      ws.edit('topic_ids.json', (t) => {
        t['統合で消えた論点'] = merged
      })
      expect(topicIdsOf(ws).has(merged), '仕込み: 論点の一覧に統合で消えた ID がある').toBe(false)
      editExplanation(ws, CASE_2, (items) => {
        items[`${CASE_2}-s1-1`].topics = [merged]
      })
      expectStop(checkPmExplanations(ws), 'topicUnknown', (f) => new RegExp(`(?<![0-9])${merged}(?![0-9])`).test(`${f.where} ${f.reason}`), '統合で論点の一覧から消えた ID')
    })

    // @covers REQ-709#known-topic-id-passes
    it('論点の一覧にある ID だけを持つ午後の解説は止めない', () => {
      const ws = gateWorkspace()
      const ids = topicIdsOf(ws)
      const linked = Object.values(ws.read(explanationFile(CASE_1)).items as Record<string, Json>).flatMap((e) => e.topics as number[])
      expect(linked.length, '仕込み: 論点に結ぶ午後の解説が無い').toBeGreaterThan(0)
      expect(linked.every((id) => ids.has(id)), '仕込み: 論点の一覧に無い ID がある').toBe(true)
      const r = checkPmExplanations(ws)
      expectPassed(r, '論点の一覧にある ID だけ')
      noneOf(r, 'topicUnknown', '論点の一覧にある ID だけ')
    })
  })

  describe('解き方の教材が事例の文と長く一致すれば止める（REQ-710）', () => {
    const quoteInto = (ws: GateWs, copied: string) =>
      editGuide(ws, (g) => {
        g.body += `\n\n## 読み方の例\n◆${copied}◆`
      })

    // @covers REQ-710#quote-at-threshold
    it('本文が事例の本文と 30 字続けて一致すると、caseQuote でその解き方の教材と一致した箇所を挙げて止める', () => {
      const ws = gateWorkspace()
      expect(ws.read(CASE_1_FILE).body.includes(QUOTE_BODY_RUN), '仕込み: 事例の本文に写す文が無い').toBe(true)
      const copied = QUOTE_BODY_RUN.slice(0, QUOTE_LENGTH)
      quoteInto(ws, copied)
      expectStop(
        checkPmExplanations(ws),
        'caseQuote',
        (f) => f.where.includes(path.basename(guideFile(REQUIRED_FIELD))) || `${f.where} ${f.reason}`.includes(copied.slice(0, 10)),
        '30 字の一致',
      )
    })

    // @covers REQ-710#quote-below-threshold
    it('事例の本文との一致が 29 字までなら止めない', () => {
      const ws = gateWorkspace()
      quoteInto(ws, QUOTE_BODY_RUN.slice(0, QUOTE_LENGTH - 1))
      const r = checkPmExplanations(ws)
      expectPassed(r, '29 字の一致')
      noneOf(r, 'caseQuote', '29 字の一致')
    })

    // @covers REQ-710#quote-of-prompt
    it('本文が設問の問いの文と 30 字続けて一致すると、caseQuote で止める', () => {
      const ws = gateWorkspace()
      expect(findItem(ws.read(CASE_3_FILE).items, `${CASE_3}-s2`).prompt, '仕込み: 問いの文に写す文が無い').toContain(QUOTE_PROMPT_RUN)
      expect(ws.read(CASE_3_FILE).body.includes(QUOTE_PROMPT_RUN.slice(0, 10)), '仕込み: 問いの文が本文にもある').toBe(false)
      const copied = QUOTE_PROMPT_RUN.slice(0, QUOTE_LENGTH)
      quoteInto(ws, copied)
      expectStop(
        checkPmExplanations(ws),
        'caseQuote',
        (f) => f.where.includes(path.basename(guideFile(REQUIRED_FIELD))) || `${f.where} ${f.reason}`.includes(copied.slice(0, 10)),
        '問いの文との 30 字の一致',
      )
    })
  })
})
