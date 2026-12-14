import { spawnSync } from 'node:child_process'
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

const REPO = decodeURIComponent(new URL('../../', import.meta.url).pathname).replace(/\/$/, '')
const DATA = 'data/eng'
const CHOICES = ['ア', 'イ', 'ウ', 'エ'] as const
const UNKNOWN_TERM = '学習者役が説明を見つけられなかった語'

type Snapshot = {
  cycle: number
  units: { order: number; topic_id: number; term: string; field: string }[]
  questions: { qid: string; topic_id: number; tests_goal: number; field: string; answer: string }[]
}

let root = ''
let repoGuards: string[] = []

function maxCycle(evalDir: string): number {
  if (!existsSync(evalDir)) return 0
  let max = 0
  for (const name of readdirSync(evalDir)) {
    const m = /^(?:pack_)?cycle_(\d+)\.json$/.exec(name)
    if (m) max = Math.max(max, Number(m[1]))
  }
  return max
}

function run(script: string, args: string[]): { status: number | null; json: unknown; stderr: string } {
  const p = spawnSync('python3', [join(REPO, 'scripts', script), ...args], { cwd: root, encoding: 'utf8', timeout: 120_000 })
  let json: unknown = null
  try {
    json = JSON.parse(p.stdout)
  } catch {
    json = null
  }
  return { status: p.status, json, stderr: `${p.stderr ?? ''}${p.error ? String(p.error) : ''}` }
}

function wrongChoice(qs: Snapshot['questions'], i: number): string {
  const avoid = new Set([qs[i].answer, qs[i - 1]?.answer, qs[i + 1]?.answer])
  return CHOICES.find((c) => !avoid.has(c)) ?? CHOICES.find((c) => c !== qs[i].answer)!
}

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'uc019-'))
  cpSync(join(REPO, DATA), join(root, DATA), { recursive: true })
  cpSync(join(REPO, 'public/figures/materials/eng'), join(root, 'public/figures/materials/eng'), { recursive: true })
  mkdirSync(join(root, 'src/shared'), { recursive: true })
  cpSync(join(REPO, 'src/shared/targets.json'), join(root, 'src/shared/targets.json'))
  repoGuards = []
})

afterEach(() => {
  for (const p of repoGuards) if (existsSync(p)) rmSync(p)
  rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 })
})

describe('UC-019 学習者役のパックを作って読ませ、伝わったかを周の結果で測る', () => {
  // @scenario UC-019
  it('周の番号を付けてパックを作り、学習者役の答えを同じ周の写しで採点して周の結果を受け取る', () => {
    const cycle = Math.max(maxCycle(join(REPO, DATA, 'eval')), maxCycle(join(root, DATA, 'eval'))) + 1
    const out = `learner_packs/eng_c${cycle}`
    const repoSnapshot = join(REPO, DATA, 'eval', `pack_cycle_${cycle}.json`)
    const repoResult = join(REPO, DATA, 'eval', `cycle_${cycle}.json`)
    repoGuards = [repoSnapshot, repoResult].filter((p) => !existsSync(p))

    const built = run('build_learner_pack.py', ['--data', DATA, '--cycle', String(cycle), '--out', out])
    expect(built.status, `パックを作れなかった: ${built.stderr}`).toBe(0)
    const pack = built.json as { snapshotPath: string; snapshot: Snapshot; files: { roadmap: string; units: string[]; quiz: string; explain?: string; figures: string[] } }
    expect(pack, 'パックを作った結果が標準出力の JSON に無い').not.toBeNull()

    expect(pack.snapshotPath).toBe(`${DATA}/eval/pack_cycle_${cycle}.json`)
    expect(existsSync(join(root, pack.snapshotPath)), 'その周のパックの写しが学びの置き場に残っていない').toBe(true)
    const snapshot = JSON.parse(readFileSync(join(root, pack.snapshotPath), 'utf8')) as Snapshot
    expect(snapshot.cycle).toBe(cycle)
    expect(existsSync(repoSnapshot) && repoGuards.includes(repoSnapshot), '写しを作業の場所の外の学びの置き場に書いた').toBe(false)

    expect(pack.files.roadmap).toBe('roadmap.md')
    expect(pack.files.quiz).toBe('quiz.md')
    expect(pack.files.explain, '語の一覧がある学びなのに説明テストが無い').toBe('explain.md')
    expect(pack.files.units.length, '単位ごとの本文がパックに無い').toBe(snapshot.units.length)
    for (const f of [pack.files.roadmap, pack.files.quiz, pack.files.explain!, ...pack.files.units, ...pack.files.figures]) {
      expect(existsSync(join(root, out, f)), `パックに ${f} が無い`).toBe(true)
    }

    const instructions = run('render_prompts.py', ['--data', DATA])
    expect(instructions.status, `学習者役への指示を描き出せなかった: ${JSON.stringify(instructions.json)} ${instructions.stderr}`).toBe(0)
    expect(instructions.json, '描き出した指示の道が標準出力の JSON に無い').toEqual({ path: `${DATA}/prompts/roadmap_learner.md` })
    const instructionsPath = (instructions.json as { path: string }).path

    expect(existsSync(join(root, instructionsPath)), '学習者役に渡す指示が描き出した道に無い').toBe(true)
    expect(out.startsWith(`${DATA}/`), 'パックの出力先が学びの置き場の中にある').toBe(false)
    expect(existsSync(join(root, out)), '学習者役に渡すパックが出力先に無い').toBe(true)

    const [known, overconfident, lost] = snapshot.units
    const answers: Record<string, string> = {}
    snapshot.questions.forEach((q, i) => {
      if (q.topic_id === known.topic_id) answers[q.qid] = q.answer
      else if (q.topic_id === overconfident.topic_id) answers[q.qid] = wrongChoice(snapshot.questions, i)
    })
    const answersFile = join(out, 'learner_answers.json')
    writeFileSync(
      join(root, answersFile),
      JSON.stringify({
        answers,
        units: [
          { topic_id: known.topic_id, minutes: 5, understood: 3, confusing: '', unknown_terms: [] },
          { topic_id: overconfident.topic_id, minutes: 6, understood: 3, confusing: '', unknown_terms: [] },
          { topic_id: lost.topic_id, minutes: 7, understood: 1, confusing: '', unknown_terms: [UNKNOWN_TERM] },
        ],
      }),
    )

    const graded = run('grade_learner.py', ['--data', DATA, '--cycle', String(cycle), '--answers', answersFile])
    expect(graded.status, `採点できなかった: ${graded.stderr}`).toBe(0)
    const result = graded.json as Record<string, any>
    expect(result, '周の結果が標準出力の JSON に無い').not.toBeNull()

    const resultPath = join(root, DATA, 'eval', `cycle_${cycle}.json`)
    expect(existsSync(resultPath), 'その周の結果が学びの置き場に残っていない').toBe(true)
    expect(JSON.parse(readFileSync(resultPath, 'utf8')), '残した周の結果と作り手に示した周の結果が違う').toEqual(result)
    expect(existsSync(repoResult) && repoGuards.includes(repoResult), '周の結果を作業の場所の外の学びの置き場に書いた').toBe(false)

    const knownCount = snapshot.questions.filter((q) => q.topic_id === known.topic_id).length
    expect(result.cycle).toBe(cycle)
    expect(result.score, '正答が写しの問題で数えられていない').toBe(`${knownCount}/${snapshot.questions.length}`)
    expect(Object.keys(result.by_goal).length, '到達基準ごとの正答が無い').toBeGreaterThan(0)
    expect(Object.keys(result.by_field).length, '分野ごとの正答が無い').toBeGreaterThan(0)

    expect(Object.keys(result.per_unit).sort(), '写しの単位が周の結果にそろっていない').toEqual(snapshot.units.map((u) => String(u.topic_id)).sort())
    expect(result.per_unit[String(known.topic_id)].understood).toBe(3)
    expect(result.per_unit[String(lost.topic_id)].understood).toBe(1)
    expect(result.reported_units).toBe(3)

    const ids = (rows: { topic_id: number }[]) => rows.map((r) => r.topic_id)
    expect(ids(result.stuck_units), '「分からなかった」の単位が詰まった単位に無い').toContain(lost.topic_id)
    expect(ids(result.overconfident_units), '「人に説明できる」なのに間違えた単位が過信の単位に無い').toContain(overconfident.topic_id)
    expect(ids(result.overconfident_units), '全問正解の単位が過信の単位に入っている').not.toContain(known.topic_id)
    expect(result.unknown_terms, '説明の無かった語が周の結果に無い').toContain(UNKNOWN_TERM)

    expect(typeof result.delta_rate, '前の周との正答率の差が無い').toBe('number')
    expect(typeof result.delta_understood, '前の周との理解の段の差が無い').toBe('number')
  }, 180_000)
})
