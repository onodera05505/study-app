import { afterAll, describe, expect, it } from 'vitest'
import { crashed, removeTemps, shadow41, type Run } from '../server/UC-041_fixture.local'
import { answerPdf, bookletPdf, fixture, placeDir, type AnswerRows } from '../server/UC-048_fixture.local'

afterAll(removeTemps)

const EXAM = '2025r07a'
const DATA = 'data/ap'
const done = (r: Run, step: string) => {
  expect(crashed(r), `${step}: ${r.out.slice(-500)}`).toBe(false)
  expect(r.code, `${step}: ${r.out.slice(-500)}`).toBe(0)
}

describe('UC-048 午後の回を取り込む', () => {
  // @scenario UC-048
  it('作り手が応用情報の午後の 1 回を取り込み、事例・解答例・事例の図表の画像と、午後の解説の束と解き方の教材の束が書き出されたことを見る', async () => {
    const s = shadow41()
    placeDir(s, 'extracted', `${DATA}/pm/extracted`)
    answerPdf(s, `${DATA}/pm/pdfs/${EXAM}_ap_pm_ans.pdf`, fixture<AnswerRows>(`answer_rows/${EXAM}.json`))
    bookletPdf(s.path(`${DATA}/pm/pdfs/${EXAM}_ap_pm_qs.pdf`), 5)
    placeDir(s, '.', DATA)

    done(await s.run('merge_pm_cases.py', [EXAM, '--data', DATA]), '午後の読み取りの結果をまとめる')
    done(await s.run('extract_pm_answers.py', [EXAM, '--data', DATA]), '解答例を結ぶ')
    placeDir(s, 'reviews', `${DATA}/pm/reviews`)
    done(await s.run('crop_pm_figures.py', [EXAM, '--data', DATA, '--dpi', '72']), '事例の図表を切り出す')
    done(await s.run('build_pm_bundles.py', ['explanations', '--exam', EXAM, '--data', DATA]), '午後の解説の束を作る')
    placeDir(s, 'explanations', `${DATA}/pm/explanations`)
    done(await s.run('build_pm_bundles.py', ['guides', '--data', DATA]), '解き方の教材の束を作る')

    expect(s.list(`${DATA}/pm/cases`)).toEqual(['2025r07a_pm01.json', '2025r07a_pm02.json', '2025r07a_pm03.json'])
    expect(JSON.parse(s.read(`${DATA}/pm/answers/${EXAM}.json`) ?? 'null')?.exam).toBe(EXAM)
    expect(s.list('public/figures/ap/pm')).toEqual(['2025r07a-pm01-fig1.png', '2025r07a-pm03-fig1.png'])
    expect(s.list(`${DATA}/pm/explanation_bundles`)).toEqual(['2025r07a-pm01.json', '2025r07a-pm02.json', '2025r07a-pm03.json'])
    expect(s.list(`${DATA}/pm/guide_bundles`)).toEqual(['security.json'])
  }, 300_000)
})
