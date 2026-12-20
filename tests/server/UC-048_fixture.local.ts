import { spawnSync } from 'node:child_process'
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { ROOT, makePdf, type Shadow41 } from './UC-041_fixture.local'

export const PM_FIXTURES = join(ROOT, 'tests', 'fixtures', 'pm')

type Json = Record<string, unknown>
export type ExtractedItem = { key: string; label: string; children?: ExtractedItem[] } & Json
export type ExtractedCase = { number: number; field: string; figures: Json[]; items: ExtractedItem[] } & Json
export type Extracted = { exam: string; cases: ExtractedCase[] }
export type CaseItem = { id: string; label: string; children?: CaseItem[] } & Json
export type PmCase = { id: string; exam: string; number: number; field: string; figures: Json[]; items: CaseItem[] } & Json
export type AnswerRow = {
  id: string
  cells: [string, string, string]
  answers: string[]
  wrap?: string[]
  or?: string[]
  named?: [string, string][]
  sup?: [number, string]
  note?: string
  noteRows?: number
  drawn?: boolean
}
export type AnswerRows = { exam: string; title: string[]; cases: { number: number; newPage?: boolean; rows: AnswerRow[] }[] }
export type AnswerExample = { text: string; alternatives: string[]; note?: string }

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

type Word = [number, number, string, number?]
type Page = { words: Word[]; rects: [number, number, number, number][] }

function layoutPdf(s: Shadow41, rel: string, pages: Page[]): void {
  const code = `
import json, os, sys, fitz
doc = fitz.open()
for page in json.loads(sys.argv[2]):
    p = doc.new_page(width=595, height=842)
    for w in page["words"]:
        p.insert_text((w[0], w[1]), w[2], fontname="helv" if w[2].isascii() else "japan", fontsize=w[3] if len(w) > 3 else 9)
    for r in page["rects"]:
        p.draw_rect(fitz.Rect(*r), color=(0, 0, 0), width=0.8)
        p.draw_line(fitz.Point(r[0] + 4, (r[1] + r[3]) / 2), fitz.Point(r[2] - 4, (r[1] + r[3]) / 2), color=(0, 0, 0), width=0.8)
os.makedirs(os.path.dirname(sys.argv[1]), exist_ok=True)
doc.save(sys.argv[1])`
  const r = spawnSync('python3', ['-c', code, s.path(rel), JSON.stringify(pages)], { encoding: 'utf8' })
  if (r.status !== 0) throw new Error(`解答例の PDF を作れない: ${r.stderr.slice(-300)}`)
}

const CHAR = 9

export function answerPdf(s: Shadow41, rel: string, rows: AnswerRows): void {
  const pages: Page[] = [{ words: [], rects: [] }]
  let page = pages[0]
  const [era, season, name, kind] = rows.title
  page.words.push([166, 53, era], [238, 53, season], [274, 53, name], [394, 53, kind], [47, 89, '午後試験'])
  let y = 107
  for (const c of rows.cases) {
    if (c.newPage) {
      page = { words: [], rects: [] }
      pages.push(page)
      y = 53
    }
    page.words.push([47, y, `問${wide(c.number)}`])
    y += 18
    page.words.push([278, y, '出題趣旨'])
    y += 15
    page.words.push([61, y, `本問では，問${wide(c.number)}の題材について理解を問う。`])
    y += 34
    page.words.push([67, y, '設問'], [243, y, '解答例・解答の要点'], [498, y, '備考'])
    const rowY: number[] = []
    for (const row of c.rows) {
      y += 15
      rowY.push(y)
      const [head, sub, blank] = row.cells
      if (head) page.words.push([/\(/.test(head) ? 52 : 63, y, head])
      if (sub) page.words.push([90, y, sub])
      if (blank) page.words.push([116, y, blank])
      const x = blank ? 132 : 111
      if (row.named) {
        row.named.forEach(([label, value], i) => {
          if (i > 0) y += 15
          page.words.push([118, y, label], [162, y, value])
        })
      }
      if (row.drawn) {
        page.rects.push([x, y - 9, x + 90, y + 21])
        y += 21
      }
      row.answers.forEach((a, i) => {
        if (i > 0) y += 14
        if (i === 0 && row.sup) {
          const [at, raised] = row.sup
          page.words.push([x, y, a.slice(0, at)], [x + at * 5, y - 4, raised, 5], [x + at * 5 + raised.length * 3, y, a.slice(at)])
        } else page.words.push([x, y, a])
        if (i === 0 && row.or) {
          let ox = x + a.length * CHAR + 12
          for (const alt of row.or) {
            page.words.push([ox, y, '又は'], [ox + 30, y, alt])
            ox += 30 + alt.length * CHAR + 12
          }
        }
      })
      for (const more of row.wrap ?? []) {
        y += 14
        page.words.push([x, y, more])
      }
    }
    c.rows.forEach((row, i) => {
      if (!row.note) return
      const last = rowY[Math.min(rowY.length - 1, i + (row.noteRows ?? 1) - 1)]
      page.words.push([471, Math.round((rowY[i] + last) / 2), row.note])
    })
    y += 35
  }
  pages.forEach((p, i) => p.words.push([290, 791, `${i + 1}/${pages.length}`], [391, 815, '©2025', 11], [424, 814, '独立行政法人情報処理推進機構', 8]))
  layoutPdf(s, rel, pages)
}

const raise = (a: string, sup?: [number, string]) => (sup ? `${a.slice(0, sup[0])}^${sup[1]}${a.slice(sup[0])}` : a)

export function expectedAnswers(rows: AnswerRows): Record<string, AnswerExample> {
  const bare = (a: string) => a.replace(/^・/, '')
  const out: Record<string, AnswerExample> = {}
  for (const c of rows.cases) {
    c.rows.forEach((r, i) => {
      if (r.drawn) return
      const text = r.named ? r.named.map(([label, value]) => `${label}：${value}`).join('　') : raise(bare(r.answers[0]), r.sup) + (r.wrap ?? []).join('')
      const noted = c.rows.slice(0, i + 1).find((n, j) => n.note && i < j + (n.noteRows ?? 1))
      out[r.id] = { text, alternatives: [...r.answers.slice(1).map(bare), ...(r.or ?? [])], ...(noted?.note ? { note: noted.note } : {}) }
    })
  }
  return out
}

export const drawnAnswers = (rows: AnswerRows): string[] => rows.cases.flatMap((c) => c.rows.filter((r) => r.drawn).map((r) => r.id))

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

export function placeBundleInputs(s: Shadow41, data: string, exams: string[] = ['2025r07a', '2024r06a'], topics = true): void {
  placeCases(s, data, [...casesOf('extracted'), ...casesOf('extracted_other')].filter((c) => exams.includes(c.exam)))
  for (const exam of exams) {
    const rows = fixture<AnswerRows>(`answer_rows/${exam}.json`)
    s.json(`${data}/pm/answers/${exam}.json`, { exam, answers: expectedAnswers(rows) })
  }
  placeDir(s, 'reviews', `${data}/pm/reviews`)
  placeDir(s, 'explanations', `${data}/pm/explanations`)
  s.write(`${data}/topic_ids.json`, readFileSync(join(PM_FIXTURES, 'topic_ids.json')))
  if (topics) s.write(`${data}/topics.json`, readFileSync(join(PM_FIXTURES, 'topics.json')))
}

export type ImageSpec =
  | { kind: 'grayRamp'; width: number; height: number; colored?: [number, number, [number, number, number]][] }
  | { kind: 'noisyBands'; width: number; height: number; seed?: number }
  | { kind: 'grayBands'; width: number; height: number; seed?: number; colored?: [number, number, [number, number, number]][] }
  | { kind: 'scattered'; width: number; height: number; seed?: number }
  | { kind: 'twoTone'; width: number; height: number }

const IMAGE_CODE = `
import json, os, random, sys
from PIL import Image
spec = json.loads(sys.argv[2])
kind, w, h = spec["kind"], spec["width"], spec["height"]
rnd = random.Random(spec.get("seed", 7))
clip = lambda v: max(0, min(255, v))
if kind == "twoTone":
    im = Image.new("1", (w, h))
    px = im.load()
    for y in range(h):
        for x in range(w):
            px[x, y] = 255 if (x // 4) % 2 else 0
else:
    im = Image.new("RGB", (w, h))
    px = im.load()
    bases = [(30, 60, 200), (200, 40, 40), (40, 160, 60), (230, 200, 40), (120, 40, 160), (20, 20, 20), (250, 250, 250), (90, 180, 200)]
    for y in range(h):
        for x in range(w):
            if kind == "grayRamp":
                v = clip(round(x * 255 / (w - 1)) + rnd.randint(-3, 3))
                px[x, y] = (v, v, v)
            elif kind == "noisyBands":
                b = bases[x * len(bases) // w]
                px[x, y] = tuple(clip(c + rnd.randint(-2, 2)) for c in b)
            elif kind == "grayBands":
                v = clip(sum(bases[x * len(bases) // w]) // 3 + rnd.randint(-2, 2))
                px[x, y] = (v, v, v)
            else:
                px[x, y] = (rnd.randint(0, 255), rnd.randint(0, 255), rnd.randint(0, 255))
    for x, y, c in spec.get("colored", []):
        px[x, y] = tuple(c)
os.makedirs(os.path.dirname(sys.argv[1]), exist_ok=True)
im.save(sys.argv[1], optimize=(kind == "twoTone"))
`

export function makePng(file: string, spec: ImageSpec): void {
  const r = spawnSync('python3', ['-c', IMAGE_CODE, file, JSON.stringify(spec)], { encoding: 'utf8' })
  if (r.status !== 0) throw new Error(`画像を作れない: ${r.stderr.slice(-300)}`)
}

export type ImageStats = { width: number; height: number; colors: number; gray: boolean; levels: number }

const STATS_CODE = `
import json, sys
from PIL import Image
im = Image.open(sys.argv[1])
w, h = im.size
data = list(im.convert("RGB").getdata())
gray = all(r == g == b for r, g, b in data)
print(json.dumps({"width": w, "height": h, "colors": len(set(data)), "gray": gray, "levels": len({r for r, g, b in data}) if gray else -1}))
`

export function imageStats(file: string): ImageStats {
  const r = spawnSync('python3', ['-c', STATS_CODE, file], { encoding: 'utf8' })
  if (r.status !== 0) throw new Error(`画像を読めない: ${file}: ${r.stderr.slice(-300)}`)
  return JSON.parse(r.stdout) as ImageStats
}

export function pixelOf(file: string, x: number, y: number): [number, number, number] {
  const r = spawnSync('python3', ['-c', 'import json,sys; from PIL import Image; print(json.dumps(Image.open(sys.argv[1]).convert("RGB").getpixel((int(sys.argv[2]), int(sys.argv[3])))))', file, String(x), String(y)], { encoding: 'utf8' })
  if (r.status !== 0) throw new Error(`画素を読めない: ${file}: ${r.stderr.slice(-300)}`)
  return JSON.parse(r.stdout) as [number, number, number]
}

const SAWTOOTH_BOOKLET_CODE = `
import io, os, random, sys, fitz
from PIL import Image
w, h = 595, 842
rnd = random.Random(7)
im = Image.new("L", (w, h))
px = im.load()
for y in range(h):
    for x in range(w):
        px[x, y] = ((x + y) % 256 + rnd.randint(-3, 3)) % 256
buf = io.BytesIO()
im.save(buf, format="PNG")
doc = fitz.open()
for i in range(int(sys.argv[2])):
    page = doc.new_page(width=w, height=h)
    page.insert_image(page.rect, stream=buf.getvalue())
os.makedirs(os.path.dirname(sys.argv[1]), exist_ok=True)
doc.save(sys.argv[1])
`

export function sawtoothBookletPdf(file: string, pages: number): void {
  const r = spawnSync('python3', ['-c', SAWTOOTH_BOOKLET_CODE, file, String(pages)], { encoding: 'utf8' })
  if (r.status !== 0) throw new Error(`階調の多い問題冊子を作れない: ${r.stderr.slice(-300)}`)
}

export const COMPACT_FIXTURES = join(ROOT, 'tests', 'fixtures', 'import', 'public', 'figures', 'ap')

export function placeCompactFixture(s: Shadow41, name: string, to: string): void {
  const from = join(COMPACT_FIXTURES, name)
  for (const f of readdirSync(from).sort()) s.write(`${to}/${f}`, readFileSync(join(from, f)))
}

export function compactCounts(stdout: string): { compacted?: number; kept?: number } | null {
  const read = (text: string) => {
    try {
      const v = JSON.parse(text) as unknown
      return v !== null && typeof v === 'object' && !Array.isArray(v) ? (v as { compacted?: number; kept?: number }) : null
    } catch {
      return null
    }
  }
  const lines = stdout.split('\n').filter((l) => l.trim() !== '')
  return read(stdout.trim()) ?? (lines.length > 0 ? read(lines[lines.length - 1]) : null)
}
