import { copyFileSync, mkdirSync } from 'node:fs'
import { basename, dirname, join } from 'node:path'
import {
  A, LOCAL_NO_PROXY, ROOT, apAnswerPdf, apPmSite, apSite, extractedQ, ipAnswerPdf, ipSite, localDistributor, makePdf, removeTemps, shadow41, type Run, type Shadow41, type Site,
} from '../../../tests/server/UC-041_fixture.local'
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
const answer = (r: Run): Answer => toolAnswer({ code: r.code ?? 1, stdout: r.stdout, stderr: r.stderr }, (run) => ({ exitCode: run.code }))
const copyFromRepo = (s: Shadow41, rel: string) => {
  mkdirSync(dirname(s.path(rel)), { recursive: true })
  copyFileSync(join(ROOT, rel), s.path(rel))
}
const str = (req: Request | null, key: string, fallback: string) => (typeof req?.[key] === 'string' ? (req[key] as string) : fallback)

const withSyllabusTopics = (s: Shadow41, req: Request | null) => copyFromRepo(s, `${str(req, 'data', 'data/ip')}/syllabus_topics.json`)

type Plan = { script: string; positional: string[]; prepare: (s: Shadow41, req: Request | null) => void; cases?: Record<string, (s: Shadow41, req: Request | null) => void> }
const PLANS: Record<string, Plan> = {
  renderPages: {
    script: 'render_pages.py',
    positional: ['exam'],
    prepare: (s, req) => makePdf(s.path(`${str(req, 'data', 'data/ip')}/pdfs/${str(req, 'exam', '2024r06')}_ip_qs.pdf`), [['問1'], ['問2'], ['問3']]),
    cases: {
      pm: (s, req) => {
        const data = str(req, 'data', 'data/ap')
        makePdf(s.path(`${data}/pm/pdfs/${str(req, 'exam', '2025r07a')}_${basename(data)}_pm_qs.pdf`), [['午後 1'], ['午後 2'], ['午後 3']])
      },
    },
  },
  mergeQuestions: {
    script: 'merge_questions.py',
    positional: ['exam'],
    prepare: (s, req) => {
      const exam = str(req, 'exam', '2024r06')
      const qs = Array.from({ length: 100 }, (_, i) => extractedQ(i + 1, 1 + Math.floor(i / 10)))
      s.json(`data/ip/extracted/${exam}/chunk_01.json`, { exam, pages: [1, 5], questions: qs.slice(0, 50) })
      s.json(`data/ip/extracted/${exam}/chunk_02.json`, { exam, pages: [6, 10], questions: qs.slice(50) })
    },
  },
  extractAnswerKeys: {
    script: 'extract_answer_keys.py',
    positional: [],
    prepare: (s, req) => ipAnswerPdf(s, `${str(req, 'pdfDir', 'data/ip/pdfs')}/2024r06_ip_ans.pdf`, (n) => A[n % 4]),
  },
  extractAnswerKeysAp: {
    script: 'extract_answer_keys_ap.py',
    positional: [],
    prepare: (s, req) => apAnswerPdf(s, `${str(req, 'data', 'data/ap')}/pdfs/2024r06h_ap_am_ans.pdf`, (n) => A[n % 4], (n) => (n <= 50 ? 'Ｔ' : n <= 60 ? 'Ｍ' : 'Ｓ')),
  },
  parseSyllabus: { script: 'parse_syllabus.py', positional: [], prepare: (s) => copyFromRepo(s, 'data/ip/syllabus_ip_ver6_5.pdf') },
  parseSyllabusAp: { script: 'parse_syllabus_ap.py', positional: [], prepare: (s) => copyFromRepo(s, 'data/ap/syllabus_ap_ver7_2.pdf') },
  buildClassifyBundles: {
    script: 'build_classify_bundles.py',
    positional: ['exam'],
    prepare: (s, req) => {
      const exam = str(req, 'exam', '2024r06h')
      const data = str(req, 'data', 'data/ap')
      const qs = [1, 2, 3, 4].map((n) => extractedQ(n, 1))
      s.json(`${data}/questions/${exam}.json`, { exam, question_count: 4, questions: qs })
      s.json(`${data}/question_fields.json`, { [exam]: { 1: 'テクノロジ系', 2: 'テクノロジ系', 3: 'マネジメント系', 4: 'ストラテジ系' } })
      s.json(`${data}/syllabus_index.json`, {
        items: [
          { number: 1, name: '離散数学', field: 'テクノロジ系', major: '基礎理論', middle: '基礎理論', middle_no: 1, terms: ['集合'] },
          { number: 2, name: '計画', field: 'マネジメント系', major: 'PM', middle: 'PM', middle_no: 14, terms: ['WBS'] },
          { number: 3, name: '情報システム戦略', field: 'ストラテジ系', major: 'システム戦略', middle: 'システム戦略', middle_no: 16, terms: ['EA'] },
        ],
      })
    },
  },
  buildTopics: {
    script: 'build_topics.py',
    positional: [],
    prepare: (s, req) => {
      const data = str(req, 'data', 'data/ip')
      s.json(`${data}/syllabus.json`, {
        version: 'x',
        items: [{ number: 1, name: '経営・組織論', field: 'ストラテジ系', major_no: 1, major: '企業と法務', middle_no: 1, middle: '企業活動', terms: ['株主総会'] }],
      })
      s.json(`${data}/exam_labels.json`, { '2024r06': '令和6年度', '2023r05': '令和5年度' })
      s.json(`${data}/answer_keys.json`, { '2024r06': { 1: 'ア', 2: 'イ', 3: 'ウ' }, '2023r05': { 1: 'ア', 2: 'イ', 3: 'ウ' } })
      for (const exam of ['2024r06', '2023r05']) {
        s.json(`${data}/questions/${exam}.json`, { exam, question_count: 3, questions: [1, 2, 3].map((n) => extractedQ(n, 1)) })
        s.json(`${data}/classified/${exam}/batch_01.json`, {
          exam,
          range: '1-3',
          classifications: [1, 2, 3].map((n) => ({ number: n, syllabus_item: 1, topic_term: n === 3 ? '決算' : '株主総会', topic_is_new: false, related_terms: [], confidence: 'high', notes: null })),
        })
      }
    },
    cases: {
      blankSyllabusTerm: withSyllabusTopics,
      unknownSyllabusItem: withSyllabusTopics,
      duplicateSyllabusTerm: withSyllabusTopics,
    },
  },
  cropFigures: {
    script: 'crop_figures.py',
    positional: [],
    prepare: (s, req) => {
      makePdf(s.path(`${str(req, 'pdfDir', 'data/ip/pdfs')}/2024r06_ip_qs.pdf`), [['問1'], ['問2 図']])
      s.json(str(req, 'boxes', 'data/ip/figures/boxes.json'), {
        '2024r06-q1': { page: 1, x0: 0.1, y0: 0.1, x1: 0.5, y1: 0.3 },
        '2024r06-q2': { page: 2, x0: 0.2, y0: 0.2, x1: 0.8, y1: 0.6 },
      })
    },
  },
}

function operation(name: string): Operation {
  return async (line: ExampleLine) => {
    const plan = PLANS[name]
    const extra = plan.cases?.[line.case]
    if (line.case !== 'ok' && !extra) throw new Unanswerable(`UC-041 ${line.operation} の例 ${line.case} の前提を知らない`)
    const s = shadow41()
    try {
      plan.prepare(s, line.request)
      extra?.(s, line.request)
      return answer(await s.run(plan.script, argumentsOf(line.request, plan.positional)))
    } finally {
      removeTemps()
    }
  }
}
const fetching = (script: string, sites: Record<string, () => Site>): Operation => async (line: ExampleLine) => {
  const site = sites[line.case]
  if (!site) throw new Unanswerable(`UC-041 ${line.operation} の例 ${line.case} の前提を知らない`)
  const origin = new URL(str(line.request, 'origin', ''))
  if (origin.hostname !== '127.0.0.1') throw new Unanswerable(`UC-041 ${line.operation}.ok: 手元でない取りに行く先には回さない（${origin.hostname}）`)
  const distributor = await localDistributor(site(), Number(origin.port))
  const s = shadow41()
  try {
    return answer(await s.run(script, argumentsOf(line.request, []), LOCAL_NO_PROXY))
  } finally {
    await distributor.close()
    removeTemps()
  }
}

export default defineHandler({
  uc: 'UC-041',
  ownProcess: true,
  operations: {
    ...Object.fromEntries(Object.keys(PLANS).map((name) => [name, operation(name)])),
    fetchPdfs: fetching('fetch_pdfs.py', { ok: () => ipSite(['2024r06']) }),
    fetchPdfsAp: fetching('fetch_pdfs_ap.py', {
      ok: () => apSite({ '2024r06': ['2024r06h'] }),
      pm: () => apPmSite({ '2025r07': ['2025r07a', '2025r07h'] }),
      pmReviewNotYet: () => apPmSite({ '2025r07': ['2025r07a', '2025r07h'] }, 'ap', ['2025r07h']),
      fePm: () => apPmSite({ '2025r07': ['2025r07a'] }, 'fe'),
    }),
  },
})
