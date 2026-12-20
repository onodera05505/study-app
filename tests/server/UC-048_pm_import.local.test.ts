import { afterAll, describe, expect, it, vi } from 'vitest'
import { crashed, pngSize, removeTemps, shadow41, type Run, type Shadow41 } from './UC-041_fixture.local'
import {
  answerPdf, bookletPdf, casesOf, drawnAnswers, expectedAnswers, fixture, leafIds, noTextPdf, placeBundleInputs, placeCases, placeDir, toolError,
  type AnswerExample, type AnswerRows, type Extracted, type PmCase,
} from './UC-048_fixture.local'

vi.setConfig({ testTimeout: 240_000 })
afterAll(removeTemps)

const EXAM = '2025r07a'
const DATA = 'data/ap'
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
const json = <T = Record<string, unknown>>(s: Shadow41, rel: string): T => JSON.parse(s.read(rel) ?? 'null') as T
const jsonFiles = (s: Shadow41, rel: string) => s.list(rel).filter((f) => f.endsWith('.json'))

const merged = (dir = 'extracted', shuffle = false) => {
  const s = shadow41()
  placeDir(s, dir, `${DATA}/pm/extracted`)
  if (shuffle) {
    for (const f of s.list(`${DATA}/pm/extracted`)) {
      const x = json<Extracted>(s, `${DATA}/pm/extracted/${f}`)
      const flip = <T extends { children?: T[] }>(items: T[]): T[] => [...items].reverse().map((it) => (it.children ? { ...it, children: flip(it.children) } : it))
      s.json(`${DATA}/pm/extracted/${f}`, { ...x, cases: [...x.cases].reverse().map((c) => ({ ...c, items: flip(c.items) })) })
    }
  }
  return { s, run: () => s.run('merge_pm_cases.py', [EXAM, '--data', DATA]) }
}

const LEAVES: Record<string, string[]> = {
  '2025r07a-pm01': ['2025r07a-pm01-s1-a', '2025r07a-pm01-s1-b', '2025r07a-pm01-s2', '2025r07a-pm01-s3-1', '2025r07a-pm01-s3-2-c'],
  '2025r07a-pm02': ['2025r07a-pm02-s1'],
  '2025r07a-pm03': ['2025r07a-pm03-s1-1', '2025r07a-pm03-s1-2', '2025r07a-pm03-s2-ア', '2025r07a-pm03-s2-イ'],
}
const allIds = (items: { id: string; children?: unknown[] }[]): string[] =>
  items.flatMap((it) => [it.id, ...(it.children ? allIds(it.children as { id: string; children?: unknown[] }[]) : [])])

describe('UC-048 午後の回を取り込み、事例・解答例・事例の図表・束をそろえる', () => {
  describe('午後の読み取りの結果を、事例の ID と設問の ID を持つ事例ごとのファイルにまとめ、無い問番号を挙げる（REQ-692）', () => {
    // @covers REQ-692#case-per-number
    it('2 つの午後の読み取りの結果にまたがる 3 つの事例を、問番号ごとに 1 つの事例のファイルに書き出す', async () => {
      const { s, run } = merged()
      ok(await run())
      expect(jsonFiles(s, `${DATA}/pm/cases`)).toEqual(['2025r07a_pm01.json', '2025r07a_pm02.json', '2025r07a_pm03.json'])
      for (const n of [1, 2, 3]) {
        const c = json<PmCase>(s, `${DATA}/pm/cases/${EXAM}_pm0${n}.json`)
        expect({ id: c.id, exam: c.exam, number: c.number }).toEqual({ id: `${EXAM}-pm0${n}`, exam: EXAM, number: n })
      }
      expect(json<PmCase>(s, `${DATA}/pm/cases/${EXAM}_pm02.json`).title).toBe('事業の拡大の戦略')
    })

    // @covers REQ-692#ids-from-structure
    it('事例の ID は回と問番号から、設問の ID は設問・小問・空欄の記号から作り、読み取りの結果の中の並びを入れ替えても同じ ID になる', async () => {
      const ids = async (shuffle: boolean) => {
        const { s, run } = merged('extracted', shuffle)
        ok(await run())
        return Object.fromEntries(
          jsonFiles(s, `${DATA}/pm/cases`).map((f) => {
            const c = json<PmCase>(s, `${DATA}/pm/cases/${f}`)
            return [c.id, { leaves: leafIds(c.items).sort(), all: allIds(c.items).sort() }]
          }),
        )
      }
      const straight = await ids(false)
      expect(Object.fromEntries(Object.entries(straight).map(([k, v]) => [k, v.leaves]))).toEqual(Object.fromEntries(Object.entries(LEAVES).map(([k, v]) => [k, [...v].sort()])))
      expect(straight['2025r07a-pm01'].all).toEqual(
        ['2025r07a-pm01-s1', '2025r07a-pm01-s1-a', '2025r07a-pm01-s1-b', '2025r07a-pm01-s2', '2025r07a-pm01-s3', '2025r07a-pm01-s3-1', '2025r07a-pm01-s3-2', '2025r07a-pm01-s3-2-c'].sort(),
      )
      expect(await ids(true)).toEqual(straight)
    })

    // @covers REQ-692#missing-numbers-listed
    it('午後の読み取りの結果に無い問番号（4〜11）を挙げ、失敗にしない', async () => {
      const { s, run } = merged()
      const r = await run()
      ok(r)
      expect(jsonFiles(s, `${DATA}/pm/cases`).length).toBe(3)
      for (const n of [4, 5, 11]) expect(new RegExp(`(^|[^0-9])0?${n}([^0-9]|$)`, 'm').test(r.out), `無い問番号 ${n} を挙げていない: ${r.out.slice(-600)}`).toBe(true)
    })

    // @covers REQ-692#katakana-blank-key
    it('プログラムの空欄のカタカナ 1 字の記号（ア・イ）の key から、その字を最後の段に持つ設問の ID を作る', async () => {
      const { s, run } = merged()
      ok(await run())
      const c = json<PmCase>(s, `${DATA}/pm/cases/${EXAM}_pm03.json`)
      const s2 = c.items.find((it) => it.id === '2025r07a-pm03-s2')
      expect(s2, `設問 2 の ID が違う: ${JSON.stringify(c.items.map((it) => it.id))}`).toBeTruthy()
      expect((s2?.children ?? []).map((ch) => ch.id)).toEqual(['2025r07a-pm03-s2-ア', '2025r07a-pm03-s2-イ'])
      expect(leafIds(c.items)).toEqual(expect.arrayContaining(['2025r07a-pm03-s2-ア', '2025r07a-pm03-s2-イ']))
    })

    // @covers REQ-692#choose-carried
    it('午後の読み取りの結果で選ぶ数の決まりが many の設問の葉は事例のファイルでも many を持ち、欄の無い設問の葉は事例のファイルでも欄を持たない', async () => {
      const { s, run } = merged()
      const rel = `${DATA}/pm/extracted/2025r07a_pm01-02.json`
      const x = json<Extracted>(s, rel)
      const s1 = x.cases.find((c) => c.number === 1)?.items.find((it) => it.key === '1')
      const b = s1?.children?.find((ch) => ch.key === 'b')
      expect(b?.answer_form, '仕込み: 問1 の設問1 の b が選択の設問の葉でない').toBe('choice')
      if (b) b.choose = 'many'
      s.json(rel, x)
      ok(await run())
      const c = json<PmCase>(s, `${DATA}/pm/cases/${EXAM}_pm01.json`)
      const leaves = (items: PmCase['items']): PmCase['items'] => items.flatMap((it) => (it.children ? leaves(it.children) : [it]))
      const all = [...leaves(c.items), ...leaves(json<PmCase>(s, `${DATA}/pm/cases/${EXAM}_pm02.json`).items)]
      const many = all.find((l) => l.id === '2025r07a-pm01-s1-b')
      expect(many?.choose, `many の設問の葉が many を持たない: ${JSON.stringify(many)}`).toBe('many')
      const others = all.filter((l) => l.id !== '2025r07a-pm01-s1-b')
      expect(others.length, '仕込み: 欄の無い設問の葉が無い').toBeGreaterThan(0)
      for (const l of others) expect('choose' in l, `欄の無い設問の葉 ${l.id} が choose を持つ: ${JSON.stringify(l)}`).toBe(false)
    })
  })

  describe('2 つの午後の読み取りの結果が同じ問番号を持てば、何も書き出さず、その問番号とファイルを名指して止める（REQ-693）', () => {
    // @covers REQ-693#same-number-in-two-files
    it('2 つの午後の読み取りの結果が問 2 を持つと CONFLICT で止め、問 2 と 2 つのファイルを名指し、事例のファイルを書き出さない', async () => {
      const { s, run } = merged('extracted_same_number')
      const reason = refused(await run(), 'CONFLICT')
      for (const f of ['2025r07a_pm01-02.json', '2025r07a_pm02-03.json']) expect(reason.includes(f), `${f} を名指していない: ${reason}`).toBe(true)
      const rest = reason.replace(/2025r07a_pm0\d-0\d\.json/g, '')
      expect(/(^|[^0-9])0?2([^0-9]|$)/.test(rest), `問番号 2 を名指していない: ${reason}`).toBe(true)
      expect(jsonFiles(s, `${DATA}/pm/cases`)).toEqual([])
    })
  })

  describe('読む物が無いか読めないか、解答例の PDF に文字の層が無ければ、何も書き出さずに名指して止める（REQ-694）', () => {
    // @covers REQ-694#extracted-missing
    it('回の午後の読み取りの結果が 1 つも無いと NOT_FOUND で止め、事例のファイルを書き出さない', async () => {
      const { s } = merged()
      refused(await s.run('merge_pm_cases.py', ['2024r06a', '--data', DATA]), 'NOT_FOUND')
      expect(jsonFiles(s, `${DATA}/pm/cases`)).toEqual([])
    })

    // @covers REQ-694#extracted-unreadable
    it('契約の形として読めない午後の読み取りの結果があると INVALID_INPUT でそのファイルを名指して止め、事例のファイルを書き出さない', async () => {
      const { s, run } = merged('extracted_unreadable')
      const reason = refused(await run(), 'INVALID_INPUT')
      expect(reason.includes('2025r07a_pm03-03.json'), `読めないファイルを名指していない: ${reason}`).toBe(true)
      expect(jsonFiles(s, `${DATA}/pm/cases`)).toEqual([])
    })

    // @covers REQ-694#answer-pdf-missing
    it('解答例の PDF が無いと NOT_FOUND で止め、解答例のファイルを書き出さない（解答例を結ぶ）', async () => {
      const s = shadow41()
      refused(await s.run('extract_pm_answers.py', [EXAM, '--data', DATA]), 'NOT_FOUND')
      expect(s.read(`${DATA}/pm/answers/${EXAM}.json`)).toBeNull()
    })

    // @covers REQ-694#answer-pdf-no-text
    it('文字の層の無い解答例の PDF は INVALID_INPUT で止め、解答例のファイルを書き出さない（解答例を結ぶ）', async () => {
      const s = shadow41()
      noTextPdf(s.path(`${DATA}/pm/pdfs/${EXAM}_ap_pm_ans.pdf`))
      refused(await s.run('extract_pm_answers.py', [EXAM, '--data', DATA]), 'INVALID_INPUT')
      expect(s.read(`${DATA}/pm/answers/${EXAM}.json`)).toBeNull()
    })

    // @covers REQ-694#booklet-missing
    it('午後の問題冊子が無いと NOT_FOUND で止め、事例の図表の画像を書き出さない（切り出す）', async () => {
      const s = shadow41()
      placeCases(s, DATA, casesOf('extracted'))
      refused(await s.run('crop_pm_figures.py', [EXAM, '--data', DATA, '--out', 'public/figures/ap/pm']), 'NOT_FOUND')
      expect(s.list('public/figures/ap/pm')).toEqual([])
    })

    // @covers REQ-694#cases-missing
    it('回の事例のファイルが無いと、切り出しも午後の解説の束も NOT_FOUND で止め、何も書き出さない', async () => {
      const s = shadow41()
      bookletPdf(s.path(`${DATA}/pm/pdfs/2024r06a_ap_pm_qs.pdf`), 5)
      s.write(`${DATA}/topic_ids.json`, JSON.stringify({ 公開鍵基盤: 1 }))
      s.write(`${DATA}/topics.json`, JSON.stringify({ topic_count: 1, question_count: 0, exams: [], topics: [{ id: 1, term: '公開鍵基盤', match_key: '公開鍵基盤' }] }))
      refused(await s.run('crop_pm_figures.py', ['2024r06a', '--data', DATA, '--out', 'public/figures/ap/pm']), 'NOT_FOUND')
      expect(s.list('public/figures/ap/pm')).toEqual([])
      refused(await s.run('build_pm_bundles.py', ['explanations', '--exam', '2024r06a', '--data', DATA]), 'NOT_FOUND')
      expect(jsonFiles(s, `${DATA}/pm/explanation_bundles`)).toEqual([])
    })

    // @covers REQ-694#topics-missing
    it('論点の一覧が無いと、午後の解説の束を作るのを NOT_FOUND で止め、束を書き出さない', async () => {
      const s = shadow41()
      placeBundleInputs(s, DATA, [EXAM], false)
      expect(s.read(`${DATA}/topics.json`)).toBeNull()
      refused(await s.run('build_pm_bundles.py', ['explanations', '--exam', EXAM, '--data', DATA]), 'NOT_FOUND')
      expect(jsonFiles(s, `${DATA}/pm/explanation_bundles`)).toEqual([])
    })

    // @covers REQ-694#bundle-input-unreadable
    it('読めない出題趣旨と採点講評の要約・午後の解説・論点の一覧があると INVALID_INPUT でそのファイルを名指して止め、束を書き出さない', async () => {
      const broken: [string, string, string[]][] = [
        [`${DATA}/pm/reviews/${EXAM}.json`, `${EXAM}.json`, ['explanations', '--exam', EXAM]],
        [`${DATA}/pm/explanations/2025r07a-pm01.json`, '2025r07a-pm01.json', ['guides']],
        [`${DATA}/topics.json`, 'topics.json', ['explanations', '--exam', EXAM]],
      ]
      for (const [rel, name, args] of broken) {
        const s = shadow41()
        placeBundleInputs(s, DATA)
        s.write(rel, '{ 読めない')
        const reason = refused(await s.run('build_pm_bundles.py', [...args, '--data', DATA]), 'INVALID_INPUT')
        expect(reason.includes(name), `${name} を名指していない: ${reason}`).toBe(true)
        expect(jsonFiles(s, `${DATA}/pm/explanation_bundles`), `${name} が読めないのに束を書いた`).toEqual([])
        expect(jsonFiles(s, `${DATA}/pm/guide_bundles`), `${name} が読めないのに束を書いた`).toEqual([])
      }
    })
  })

  describe('解答例の PDF から、回のすべての問番号の設問の ID を鍵にした解答例のファイルを書き出し、答えの文字の無い設問の葉を挙げる（REQ-695）', () => {
    const rows = fixture<AnswerRows>(`answer_rows/${EXAM}.json`)
    const want = expectedAnswers(rows)
    const extracted = async () => {
      const s = shadow41()
      answerPdf(s, `${DATA}/pm/pdfs/${EXAM}_ap_pm_ans.pdf`, rows)
      placeCases(s, DATA, casesOf('extracted'))
      const r = await s.run('extract_pm_answers.py', [EXAM, '--data', DATA])
      return { s, r, out: json<{ exam: string; answers: Record<string, AnswerExample> }>(s, `${DATA}/pm/answers/${EXAM}.json`) }
    }
    const flat = (t: string) => t.replace(/^・/, '').replace(/[\s^]+/g, '').replace(/[⁰¹²³⁴⁵⁶⁷⁸⁹]/g, (d) => String('⁰¹²³⁴⁵⁶⁷⁸⁹'.indexOf(d)))
    const bare = (a: AnswerExample) => ({ text: flat(a.text), alternatives: a.alternatives.map(flat) })
    const NAMED = '2025r07a-pm04-s1-1'
    const NOTED = ['2025r07a-pm04-s3-c', '2025r07a-pm04-s3-d']

    // @covers REQ-695#keyed-by-item-id
    it('設問・小問・空欄（英小文字・カタカナ）の深さの違う解答例が、事例のファイルの設問の葉と同じ ID の鍵で、続きの行・上付きの字を含め、ページの下の番号と著作権の表示を混ぜずに書き出される', async () => {
      const { s, r, out } = await extracted()
      ok(r)
      expect(out?.exam).toBe(EXAM)
      expect(Object.keys(out.answers).sort()).toEqual(Object.keys(want).sort())
      const caseLeaves = jsonFiles(s, `${DATA}/pm/cases`).flatMap((f) => leafIds(json<PmCase>(s, `${DATA}/pm/cases/${f}`).items))
      expect(Object.keys(out.answers)).toEqual(expect.arrayContaining(caseLeaves))
      for (const [id, a] of Object.entries(want)) {
        if (id === NAMED) continue
        expect(bare(out.answers[id]).text, id).toBe(flat(a.text))
      }
      const named = flat(out.answers[NAMED].text)
      for (const part of ['通過前', '200.α.β.2', '通過後', '172.20.1.14']) expect(named.includes(part), `${NAMED} に ${part} が無い: ${named}`).toBe(true)
    })

    // @covers REQ-695#all-numbers-written
    it('事例のファイルがまだ無い問番号（問 4）の解答例も、同じ作り方の鍵で書き出される', async () => {
      const { s, r, out } = await extracted()
      ok(r)
      expect(s.read(`${DATA}/pm/cases/${EXAM}_pm04.json`)).toBeNull()
      const pm04 = Object.keys(want).filter((id) => id.startsWith('2025r07a-pm04-')).sort()
      expect(pm04.length).toBeGreaterThan(0)
      expect(Object.keys(out.answers).filter((id) => id.startsWith('2025r07a-pm04-')).sort()).toEqual(pm04)
      expect(bare(out.answers['2025r07a-pm04-s1-2']).text).toBe('社外のメールサーバから送信されたメールを中継する処理')
    })

    // @covers REQ-695#alternatives-kept
    it('1 つの設問の葉に答えが 2 つ並ぶ（行を分けるか「又は」でつなぐ）と、1 つ目を解答例、残りを別解として書き出し、並べていない設問の葉の別解は空になる', async () => {
      const { r, out } = await extracted()
      ok(r)
      expect(bare(out.answers['2025r07a-pm01-s1-a'])).toEqual({ text: '認証サーバ', alternatives: ['RADIUSサーバ'] })
      expect(bare(out.answers['2025r07a-pm04-s2-a'])).toEqual({ text: '受容', alternatives: ['保有'] })
      for (const [id, a] of Object.entries(out.answers)) if (!['2025r07a-pm01-s1-a', '2025r07a-pm04-s2-a'].includes(id)) expect(a.alternatives, id).toEqual([])
    })

    // @covers REQ-695#note-kept
    it('備考（順不同）を添えた設問の葉は備考を持ち、添えていない設問の葉は備考の欄を持たない', async () => {
      const { r, out } = await extracted()
      ok(r)
      for (const id of NOTED) expect(out.answers[id]?.note, id).toBe('順不同')
      for (const [id, a] of Object.entries(out.answers)) if (!NOTED.includes(id)) expect('note' in a, `${id} が備考の欄を持つ: ${JSON.stringify(a)}`).toBe(false)
    })

    // @covers REQ-695#drawn-answer-named
    it('答えが図で描かれて文字の無い設問の葉は解答例のファイルに書かず、その設問の ID を挙げ、失敗にしない', async () => {
      const { r, out } = await extracted()
      ok(r)
      const drawn = drawnAnswers(rows)
      expect(drawn).toEqual(['2025r07a-pm04-s2-b'])
      for (const id of drawn) {
        expect(id in out.answers, `${id} を書いた: ${JSON.stringify(out.answers[id])}`).toBe(false)
        expect(r.out.includes(id), `${id} を挙げていない: ${r.out.slice(-600)}`).toBe(true)
      }
    })
  })

  describe('事例の図表のうち範囲を持つ物ごとに、問題冊子のページの範囲を事例の ID と事例の図表の ID の名前の画像にする（REQ-696）', () => {
    const cropped = async () => {
      const s = shadow41()
      placeCases(s, DATA, casesOf('extracted'))
      bookletPdf(s.path(`${DATA}/pm/pdfs/${EXAM}_ap_pm_qs.pdf`), 5)
      const r = await s.run('crop_pm_figures.py', [EXAM, '--data', DATA, '--dpi', '72'])
      return { s, r, files: s.list('public/figures/ap/pm').filter((f) => f.endsWith('.png')) }
    }

    // @covers REQ-696#figure-per-box
    it('範囲を持つ事例の図表ごとに、そのページの範囲を事例の ID と事例の図表の ID の名前の画像にする', async () => {
      const { s, r, files } = await cropped()
      ok(r)
      expect(files.includes('2025r07a-pm01-fig1.png') && files.includes('2025r07a-pm03-fig1.png'), `画像が無い: ${files.join(',')}`).toBe(true)
      const near = (got: number, want: number) => got >= want * 0.95 && got <= want * 1.15
      const fig1 = pngSize(s.path('public/figures/ap/pm/2025r07a-pm01-fig1.png'))
      expect(near(fig1.width, 595 * 0.5) && near(fig1.height, 842 * 0.3), `範囲の大きさでない: ${fig1.width}x${fig1.height}`).toBe(true)
      const fig3 = pngSize(s.path('public/figures/ap/pm/2025r07a-pm03-fig1.png'))
      expect(near(fig3.width, 595 * 0.5) && near(fig3.height, 842 * 0.5), `範囲の大きさでない: ${fig3.width}x${fig3.height}`).toBe(true)
    })

    // @covers REQ-696#table-without-box-skipped
    it('範囲を持たず文字の表だけを持つ事例の図表は画像にしない', async () => {
      const { r, files } = await cropped()
      ok(r)
      expect(files.sort()).toEqual(['2025r07a-pm01-fig1.png', '2025r07a-pm03-fig1.png'])
    })
  })

  describe('事例ごとに、事例・解答例・出題趣旨と採点講評の要約・論点の一覧を 1 つの午後の解説の束にする（REQ-697）', () => {
    const built = async (args: string[]) => {
      const s = shadow41()
      placeBundleInputs(s, DATA)
      const r = await s.run('build_pm_bundles.py', ['explanations', ...args, '--data', DATA])
      const dir = `${DATA}/pm/explanation_bundles`
      return { s, r, files: jsonFiles(s, dir), bundle: (id: string) => json<Record<string, unknown>>(s, `${dir}/${id}.json`) }
    }
    const cases = Object.fromEntries([...casesOf('extracted'), ...casesOf('extracted_other')].map((c) => [c.id, c]))

    // @covers REQ-697#bundle-per-case
    it('回の事例ごとに束を 1 つ書き出し、束がその事例の設問の葉の解答例だけを持つ', async () => {
      const { r, files, bundle } = await built(['--exam', EXAM])
      ok(r)
      expect(files).toEqual(['2025r07a-pm01.json', '2025r07a-pm02.json', '2025r07a-pm03.json'])
      for (const id of Object.keys(LEAVES)) {
        const b = bundle(id) as { case: PmCase; answers: Record<string, unknown> }
        expect(b.case.id).toBe(id)
        expect(Object.keys(b.answers).sort()).toEqual(leafIds(cases[id].items).sort())
      }
    })

    // @covers REQ-697#review-and-topics-included
    it('束が事例の出題趣旨と採点講評の要約と、論点の ID と、論点の一覧（topics.json）の表示用の名前の一覧を持つ', async () => {
      const { r, bundle } = await built(['--exam', EXAM])
      ok(r)
      const reviews = fixture<{ reviews: Record<string, unknown> }>(`reviews/${EXAM}.json`).reviews
      for (const id of ['2025r07a-pm01', '2025r07a-pm02']) {
        const b = bundle(id) as { review: unknown; topics: { id: number; term: string }[] }
        expect(b.review, id).toEqual(reviews[id])
        expect([...b.topics].sort((x, y) => x.id - y.id), id).toEqual([{ id: 1, term: '公開鍵基盤（PKI）' }, { id: 2, term: '企業の成長戦略' }])
      }
    })

    // @covers REQ-697#no-summary-for-case
    it('出題趣旨と採点講評の要約のファイルに無い事例と、そのファイルの無い回の事例の束は、要約を空の値で持って書き出す', async () => {
      const inFile = await built(['--exam', EXAM])
      ok(inFile.r)
      expect(inFile.bundle('2025r07a-pm03').review).toBeNull()
      const noFile = await built(['--exam', '2024r06a'])
      ok(noFile.r)
      expect(noFile.files).toEqual(['2024r06a-pm01.json'])
      expect(noFile.bundle('2024r06a-pm01').review).toBeNull()
    })

    // @covers REQ-697#all-exams-when-unspecified
    it('回を指定しないと、午後の置き場のすべての回の事例ごとに束を書き出す', async () => {
      const { r, files } = await built([])
      ok(r)
      expect(files).toEqual(['2024r06a-pm01.json', '2025r07a-pm01.json', '2025r07a-pm02.json', '2025r07a-pm03.json'])
    })
  })

  describe('午後の分野ごとに、午後の解説のある事例とその午後の解説を 1 つの解き方の教材の束にする（REQ-698）', () => {
    const built = async () => {
      const s = shadow41()
      placeBundleInputs(s, DATA)
      const r = await s.run('build_pm_bundles.py', ['guides', '--data', DATA])
      return { s, r, files: jsonFiles(s, `${DATA}/pm/guide_bundles`) }
    }

    // @covers REQ-698#explained-cases-only
    it('分野の束が、午後の解説のある事例とその午後の解説だけを持ち、午後の解説の無い事例を持たない', async () => {
      const { s, r } = await built()
      ok(r)
      const b = json<{ field: string; cases: { case: PmCase; explanations: unknown }[] }>(s, `${DATA}/pm/guide_bundles/security.json`)
      expect(b.field).toBe('security')
      expect(b.cases.map((c) => c.case.id)).toEqual(['2025r07a-pm01'])
      expect(b.cases[0].explanations).toEqual(fixture('explanations/2025r07a-pm01.json'))
    })

    // @covers REQ-698#field-without-explanations-skipped
    it('午後の解説のある事例が無い分野の束を書き出さない', async () => {
      const { r, files } = await built()
      ok(r)
      expect(files).toEqual(['security.json'])
    })
  })
})
