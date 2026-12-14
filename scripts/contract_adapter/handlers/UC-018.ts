import { readFile, writeFile } from 'node:fs/promises'
import { defineHandler, Unanswerable, type ExampleLine, type Operation } from '../kit/protocol'
import { answerOf, argsOf, inShadow, unknownCase, type ProjectShadow } from '../kit/td'

const CASES = ['badArguments', 'pass', 'unknownLearning', 'notQualification', 'dirOutsideLearning', 'outsideBeforeMissing', 'dirMissing', 'notQualificationBeforeDirMissing']

type Finding = { kind: string; where: string }

async function warningsOf(s: ProjectShadow, args: string[]): Promise<Finding[]> {
  const run = await s.run(['python3', 'scripts/check_materials.py', ...args], 300_000)
  const last = run.stdout.split('\n').filter((l) => l.trim() !== '').pop() ?? ''
  try {
    return ((JSON.parse(last) as { warnings?: Finding[] }).warnings ?? []) as Finding[]
  } catch {
    throw new Unanswerable(`前提を作れない: 門の最後の行が読めない: ${last.slice(0, 200)}`)
  }
}

async function clearCalcMention(s: ProjectShadow, data: string, where: string): Promise<void> {
  const m = /^(materials(?:_v\d+)?\/[^\s]+\.json)\s+id=(\d+)/.exec(where)
  if (!m) throw new Unanswerable(`前提を作れない: 警告の箇所を読めない: ${where}`)
  const rel = `${data}/${m[1]}`
  const body = JSON.parse(await readFile(s.path(rel), 'utf8')) as { materials: Array<{ topic_id: number; explanation?: string }> }
  for (const mat of body.materials) if (mat.topic_id === Number(m[2]) && mat.explanation) mat.explanation = mat.explanation.replaceAll('計算', '処理')
  await writeFile(s.path(rel), JSON.stringify(body, null, 2))
}

const checkMaterials: Operation = (line: ExampleLine) => {
  if (!CASES.includes(line.case)) unknownCase(line)
  const args = argsOf(line.request)
  if (line.case !== 'pass') return inShadow({}, async (s) => answerOf(await s.run(['python3', 'scripts/check_materials.py', ...args], 300_000), [0, 1]))
  const data = String(line.request?.data)
  const key = data.split('/').pop()!
  return inShadow({ learnings: [key] }, async (s) => {
    const warnings = await warningsOf(s, args)
    const other = warnings.filter((w) => w.kind !== 'calcWithoutFormula')
    if (other.length) throw new Unanswerable(`前提を作れない: 警告の無い ${key} にできない種類の警告がある: ${[...new Set(other.map((w) => w.kind))].join(',')}`)
    for (const w of warnings) await clearCalcMention(s, data, w.where)
    return answerOf(await s.run(['python3', 'scripts/check_materials.py', ...args], 300_000), [0, 1])
  })
}

export default defineHandler({
  uc: 'UC-018',
  parallel: true,
  operations: { checkMaterials },
})
