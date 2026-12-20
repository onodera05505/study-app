import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { basename, join } from 'node:path'
import { removeTemps, ROOT, shadow41, type Run, type Shadow41 } from '../../../tests/server/UC-041_fixture.local'
import {
  answerPdf, bookletPdf, casesOf, compactCounts, fixture, noTextPdf, placeBundleInputs, placeCases, placeDir, type AnswerRows,
} from '../../../tests/server/UC-048_fixture.local'
import { defineHandler, Unanswerable, type Answer, type ExampleLine, type Operation } from '../kit/protocol'
import { toolAnswer } from '../kit/tool'

type Request = Record<string, unknown>
const flag = (name: string) => `--${name.replace(/([a-z0-9])([A-Z])/g, '$1-$2').toLowerCase()}`
function argumentsOf(request: Request | null, positional: string[]): string[] {
  const body = request ?? {}
  const out: string[] = positional.filter((k) => body[k] !== undefined).map((k) => String(body[k]))
  for (const [key, v] of Object.entries(body)) {
    if (positional.includes(key) || v === undefined || v === null || v === false) continue
    if (v === true) out.push(flag(key))
    else if (Array.isArray(v)) out.push(flag(key), ...v.map(String))
    else out.push(flag(key), String(v))
  }
  return out
}
const str = (req: Request | null, key: string, fallback: string) => (typeof req?.[key] === 'string' ? (req[key] as string) : fallback)
const dataOf = (req: Request | null) => str(req, 'data', 'data/ap')
const EXAM = '2025r07a'

type Plan = {
  script: string
  positional: string[]
  cases: string[]
  prepare: (s: Shadow41, req: Request | null, name: string) => void
  response?: (s: Shadow41, req: Request | null, run: Run) => Record<string, unknown>
}

const PLANS: Record<string, Plan> = {
  mergePmCases: {
    script: 'merge_pm_cases.py',
    positional: ['exam'],
    cases: ['ok', 'extractedMissing', 'extractedUnreadable', 'sameNumber'],
    prepare: (s, req) => {
      const data = dataOf(req)
      for (const dir of ['extracted', 'extracted_unreadable', 'extracted_same_number']) placeDir(s, dir, `${data}/pm/${dir}`)
    },
  },
  extractPmAnswers: {
    script: 'extract_pm_answers.py',
    positional: ['exam'],
    cases: ['ok', 'answerPdfMissing', 'noTextLayer'],
    prepare: (s, req) => {
      const data = dataOf(req)
      answerPdf(s, `${data}/pm/pdfs/${EXAM}_${basename(data)}_pm_ans.pdf`, fixture<AnswerRows>(`answer_rows/${EXAM}.json`))
      noTextPdf(s.path(`${data}/pm/pdfs_no_text/${EXAM}_${basename(data)}_pm_ans.pdf`))
    },
  },
  cropPmFigures: {
    script: 'crop_pm_figures.py',
    positional: ['exam'],
    cases: ['ok', 'casesMissing', 'caseUnreadable'],
    prepare: (s, req) => {
      const data = dataOf(req)
      placeCases(s, data, casesOf('extracted'))
      for (const exam of [EXAM, '2023r05a']) bookletPdf(s.path(`${data}/pm/pdfs/${exam}_${basename(data)}_pm_qs.pdf`), 5)
      s.write(`${data}/pm/cases/2023r05a_pm01.json`, '{ 読めない')
    },
  },
  compactPmFigures: {
    script: 'compact_pm_figures.py',
    positional: [],
    cases: ['ok', 'dirMissing', 'imageUnreadable'],
    prepare: (s, req) => {
      const dir = str(req, 'dir', `public/figures/${basename(dataOf(req))}/pm`)
      const from = join(ROOT, dir)
      if (!existsSync(from)) return
      for (const f of readdirSync(from).sort()) s.write(`${dir}/${f}`, readFileSync(join(from, f)))
    },
    response: (_s, _req, run) => compactCounts(run.stdout) ?? {},
  },
  buildPmBundles: {
    script: 'build_pm_bundles.py',
    positional: ['kind'],
    cases: ['explanations', 'guides', 'casesMissing', 'topicsMissing', 'inputUnreadable'],
    prepare: (s, req, name) => {
      const data = dataOf(req)
      placeBundleInputs(s, data, [EXAM], name !== 'topicsMissing')
      if (name === 'inputUnreadable') s.write(`${data}/pm/explanations/${EXAM}-pm01.json`, '{ 読めない')
    },
    response: (s, req) => {
      const kind = str(req, 'kind', 'explanations')
      const out = str(req, 'out', `${dataOf(req)}/pm/${kind === 'guides' ? 'guide_bundles' : 'explanation_bundles'}`)
      return { bundles: s.list(out).filter((f) => f.endsWith('.json')).length }
    },
  },
}

function operation(name: string): Operation {
  return async (line: ExampleLine): Promise<Answer> => {
    const plan = PLANS[name]
    if (!plan.cases.includes(line.case)) throw new Unanswerable(`UC-048 ${line.operation} の例 ${line.case} の前提を知らない`)
    const s = shadow41(['ap'])
    try {
      plan.prepare(s, line.request, line.case)
      const run = await s.run(plan.script, argumentsOf(line.request, plan.positional))
      return toolAnswer({ code: run.code ?? 1, stdout: run.stdout, stderr: run.stderr }, (r) => ({ exitCode: r.code, ...(plan.response?.(s, line.request, run) ?? {}) }))
    } finally {
      removeTemps()
    }
  }
}

export default defineHandler({
  uc: 'UC-048',
  ownProcess: true,
  operations: Object.fromEntries(Object.keys(PLANS).map((name) => [name, operation(name)])),
})
