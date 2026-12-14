import { afterAll, describe, expect, it } from 'vitest'
import {
  LIMITS, REGISTRY, allQuestions, answersWith, cleanupWorkspaces, detailOf, findingsAbout, grid, learning, materialAt,
  perfectAnswers, runGate, table, unitAt, unitNeedles,
} from '../server/UC-021_fixture'

afterAll(cleanupWorkspaces)

describe('UC-021 ロードマップ型の学び全体を配る前に教材の門で確かめる', () => {
  // @scenario UC-021
  it('UC-021 ロードマップ型の学び全体を配る前に教材の門で確かめる', () => {
    const l = learning('eng', 12)
    const avoid = materialAt(l, 2)
    avoid.explanation = avoid.explanation!.replace(/です。$/, `${REGISTRY.eng.roadmapSpec.ngWords[0]}の${l.fresh(4)}です。`)
    materialAt(l, 4).detail = detailOf(l, table(grid(l, LIMITS.tableColumns.max + 1, 3)))
    const long = materialAt(l, 6)
    long.explanation += `\n\n${Array.from({ length: 40 }, () => `${l.fresh(40)}です。`).join('')}`

    const r = runGate(l, { 'solve_A.json': { solver: 'A', answers: perfectAnswers(l) }, 'solve_B.json': answersWith(l, 2) })
    expect(r.json, `門の結果が標準出力の最後の行に無い: ${r.stdout.slice(-400)}${r.stderr.slice(-400)}`).not.toBeNull()
    const result = r.json
    const stopsOf = (...kinds: string[]) => kinds.flatMap((k) => findingsAbout(result.stops, k))

    expect(stopsOf('prereqAfter', 'summaryMissing', 'chapterMissing', 'tierMissing'), 'そろったロードマップを止めた').toEqual([])

    expect(
      stopsOf('unreadableOutput', 'duplicate', 'termMismatch', 'missingMaterial', 'missingElement', 'brokenTable', 'headingLevel', 'unknownSource', 'unresolvedTerm', 'bannedPattern'),
      'そろった教材を止めた',
    ).toEqual([])

    expect(stopsOf('questionShape', 'unknownGoal', 'duplicateQid', 'questionCount', 'independentMismatch'), 'そろった確認問題か閾値の内の独立解答を止めた').toEqual([])

    expect(findingsAbout(result.warnings, 'avoidWord', ...unitNeedles(unitAt(l, 2))).length, '避ける語の警告が無い').toBeGreaterThan(0)
    expect(findingsAbout(result.warnings, 'tableTooWide', ...unitNeedles(unitAt(l, 4))).length, '表示の制約の外の表の警告が無い').toBeGreaterThan(0)
    expect(findingsAbout([...result.stops, ...result.warnings], null, ...unitNeedles(unitAt(l, 6))), '情報の量の多い教材を挙げた').toEqual([])

    expect(r.lines.length, '人が読む結果の行が無い').toBeGreaterThanOrEqual(2)
    expect(result.topics, '見た論点の数がロードマップの単位の数と違う').toBe(l.roadmap.units.length)
    expect(result.questions, '見た問題の数が確認問題の数と違う').toBe(allQuestions(l).length)
    expect(result.stops, '止める理由が無いのに止める理由を返した').toEqual([])
    expect(result.limits).toEqual(LIMITS)
    expect(result.exitCode).toBe(0)

    expect(r.code, '止める理由が無いのに通さなかった').toBe(0)
    for (const f of result.warnings) {
      expect(typeof f.where === 'string' && f.where.length > 0 && typeof f.reason === 'string' && f.reason.length > 0, '警告に箇所か理由が無い').toBe(true)
    }
  }, 120_000)
})
