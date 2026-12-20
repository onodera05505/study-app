import { spawnSync } from 'node:child_process'
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { ROOT, makePdf, wordsPdf, type Shadow41 } from './UC-041_fixture.local'

export const PM_FIXTURES = join(ROOT, 'tests', 'fixtures', 'pm')

type Json = Record<string, unknown>
export type ExtractedItem = { key: string; label: string; children?: ExtractedItem[] } & Json
export type ExtractedCase = { number: number; field: string; figures: Json[]; items: ExtractedItem[] } & Json
export type Extracted = { exam: string; cases: ExtractedCase[] }
export type CaseItem = { id: string; label: string; children?: CaseItem[] } & Json
export type PmCase = { id: string; exam: string; number: number; field: string; figures: Json[]; items: CaseItem[] } & Json
export type AnswerRow = { id: string; cells: [string, string, string]; answers: string[] }
export type AnswerRows = { exam: string; title: string[]; cases: { number: number; rows: AnswerRow[] }[] }

export const fixture = <T = Json>(rel: string): T => JSON.parse(readFileSync(join(PM_FIXTURES, rel), 'utf8')) as T
export const fixtureFiles = (dir: string): string[] => readdirSync(join(PM_FIXTURES, dir)).filter((f) => f.endsWith('.json')).sort()

export function placeDir(s: Shadow41, dir: string, to: string): void {
  for (const f of fixtureFiles(dir)) s.write(`${to}/${f}`, readFileSync(join(PM_FIXTURES, dir, f)))
}

export const caseId = (exam: string, number: number) => `${exam}-pm${String(number).padStart(2, '0')}`

export function toCase(exam: string, c: ExtractedCase): PmCase {
  const id = caseId(exam, c.number)
  const item = (it: ExtractedItem, parent: string, top: boolean): CaseItem => {
    const { key, children, ...rest } = it
    const own = top ? `${parent}-s${key}` : `${parent}-${key}`
    return { id: own, ...rest, ...(children ? { children: children.map((ch) => item(ch, own, false)) } : {}) } as CaseItem
  }
  return { id, exam, ...c, items: c.items.map((it) => item(it, id, true)) } as PmCase
}

export function casesOf(dir: string): PmCase[] {
  return fixtureFiles(dir).flatMap((f) => {
    const x = fixture<Extracted>(`${dir}/${f}`)
    return x.cases.map((c) => toCase(x.exam, c))
  })
}

export function leafIds(items: CaseItem[]): string[] {
  return items.flatMap((it) => (it.children ? leafIds(it.children) : [it.id]))
}

export function placeCases(s: Shadow41, data: string, cases: PmCase[]): void {
  for (const c of cases) s.json(`${data}/pm/cases/${c.exam}_pm${String(c.number).padStart(2, '0')}.json`, c)
}

const FULL = '０１２３４５６７８９'
const wide = (n: number) => String(n).replace(/[0-9]/g, (d) => FULL[Number(d)])

export function answerPdf(s: Shadow41, rel: string, rows: AnswerRows): void {
  const words: [number, number, string][] = []
  const [era, season, name, kind] = rows.title
  words.push([166, 53, era], [238, 53, season], [274, 53, name], [394, 53, kind], [47, 89, '午後試験'])
  let y = 107
  for (const c of rows.cases) {
    words.push([47, y, `問${wide(c.number)}`])
    y += 18
    words.push([278, y, '出題趣旨'])
    y += 15
    words.push([61, y, `本問では，問${wide(c.number)}の題材について理解を問う。`])
    y += 34
    words.push([67, y, '設問'], [243, y, '解答例・解答の要点'], [498, y, '備考'])
    for (const row of c.rows) {
      y += 15
      const [head, sub, blank] = row.cells
      if (head) words.push([/\(/.test(head) ? 52 : 63, y, head])
      if (sub) words.push([90, y, sub])
      if (blank) words.push([116, y, blank])
      row.answers.forEach((a, i) => {
        if (i > 0) y += 14
        words.push([blank ? 132 : 111, y, a])
      })
    }
    y += 35
  }
  wordsPdf(s, rel, [words])
}

export function expectedAnswers(rows: AnswerRows): Record<string, { text: string; alternatives: string[] }> {
  const bare = (a: string) => a.replace(/^・/, '')
  return Object.fromEntries(rows.cases.flatMap((c) => c.rows.map((r) => [r.id, { text: bare(r.answers[0]), alternatives: r.answers.slice(1).map(bare) }])))
}

export function noTextPdf(file: string, pages = 2): void {
  makePdf(file, Array.from({ length: pages }, () => []))
  const r = spawnSync('python3', ['-c', 'import fitz,sys; d=fitz.open(sys.argv[1]); [p.draw_rect(fitz.Rect(50,50,300,200), fill=(0.6,0.6,0.6)) for p in d]; d.saveIncr()', file], { encoding: 'utf8' })
  if (r.status !== 0) throw new Error(`文字の層の無い PDF を作れない: ${r.stderr.slice(-300)}`)
}

export function bookletPdf(file: string, pages: number): void {
  makePdf(file, Array.from({ length: pages }, (_, i) => [`午後の問題冊子 ${i + 1} ページ`]))
}

export function toolError(stdout: string): { code?: string; reason?: string } | null {
  const read = (text: string) => {
    try {
      return (JSON.parse(text) as { error?: { code?: string; reason?: string } }).error ?? null
    } catch {
      return null
    }
  }
  const lines = stdout.split('\n').filter((l) => l.trim() !== '')
  return read(stdout.trim()) ?? (lines.length > 0 ? read(lines[lines.length - 1]) : null)
}

export function placeBundleInputs(s: Shadow41, data: string, exams: string[] = ['2025r07a', '2024r06a']): void {
  placeCases(s, data, [...casesOf('extracted'), ...casesOf('extracted_other')].filter((c) => exams.includes(c.exam)))
  for (const exam of exams) {
    const rows = fixture<AnswerRows>(`answer_rows/${exam}.json`)
    s.json(`${data}/pm/answers/${exam}.json`, { exam, answers: expectedAnswers(rows) })
  }
  placeDir(s, 'reviews', `${data}/pm/reviews`)
  placeDir(s, 'explanations', `${data}/pm/explanations`)
  s.write(`${data}/topic_ids.json`, readFileSync(join(PM_FIXTURES, 'topic_ids.json')))
}
