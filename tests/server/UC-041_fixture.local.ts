import { spawn, spawnSync } from 'node:child_process'
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createServer as createHttpServer, type IncomingMessage } from 'node:http'
import type { AddressInfo, Socket } from 'node:net'

export const ROOT = join(fileURLToPath(new URL('.', import.meta.url)), '..', '..')

const SANDBOX: string | null =
  process.platform === 'darwin' && existsSync('/usr/bin/sandbox-exec')
    ? `(version 1)(allow default)(deny network-outbound (remote ip "*:*"))(allow network-outbound (remote ip "localhost:*"))(deny file-write* (subpath ${JSON.stringify(dirname(ROOT))}))`
    : null

const temps: string[] = []
export function removeTemps(): void {
  for (const dir of temps.splice(0)) rmSync(dir, { recursive: true, force: true })
}

export type Run = { code: number | null; stdout: string; stderr: string; out: string }
export type Shadow41 = {
  root: string
  path: (rel: string) => string
  write: (rel: string, content: string | Buffer) => void
  json: (rel: string, value: unknown) => void
  read: (rel: string) => string | null
  list: (rel: string) => string[]
  run: (script: string, args?: string[], env?: Record<string, string>) => Promise<Run>
}

export function shadow41(learnings: string[] = ['ip', 'ap', 'fe']): Shadow41 {
  const base = mkdtempSync(join(tmpdir(), 'uc041-'))
  temps.push(base)
  const root = join(base, 'root')
  mkdirSync(join(root, 'src'), { recursive: true })
  const cp = spawnSync('cp', [process.platform === 'darwin' ? '-cR' : '-R', join(ROOT, 'scripts'), `${root}/`])
  if (cp.status !== 0) cpSync(join(ROOT, 'scripts'), join(root, 'scripts'), { recursive: true })
  cpSync(join(ROOT, 'src', 'shared'), join(root, 'src', 'shared'), { recursive: true })
  for (const k of learnings) mkdirSync(join(root, 'data', k), { recursive: true })
  const path = (rel: string) => join(root, rel)
  const write = (rel: string, content: string | Buffer) => {
    mkdirSync(dirname(path(rel)), { recursive: true })
    writeFileSync(path(rel), content)
  }
  return {
    root,
    path,
    write,
    json: (rel, value) => write(rel, JSON.stringify(value, null, 1)),
    read: (rel) => (existsSync(path(rel)) ? readFileSync(path(rel), 'utf8') : null),
    list: (rel) => (existsSync(path(rel)) ? readdirSync(path(rel)).sort() : []),
    run: (script, args = [], env = {}) =>
      new Promise((resolve) => {
        const command = SANDBOX ? 'sandbox-exec' : 'python3'
        const argv = [...(SANDBOX ? ['-p', SANDBOX, 'python3'] : []), join(root, 'scripts', script), ...args]
        const child = spawn(command, argv, {
          cwd: root,
          env: {
            ...process.env,
            HTTPS_PROXY: 'http://127.0.0.1:9',
            HTTP_PROXY: 'http://127.0.0.1:9',
            https_proxy: 'http://127.0.0.1:9',
            http_proxy: 'http://127.0.0.1:9',
            NO_PROXY: '',
            no_proxy: '',
            ...env,
          },
        })
        let stdout = ''
        let stderr = ''
        child.stdout.on('data', (c) => (stdout += c))
        child.stderr.on('data', (c) => (stderr += c))
        const timer = setTimeout(() => child.kill('SIGKILL'), 240_000)
        child.on('close', (code) => {
          clearTimeout(timer)
          resolve({ code, stdout, stderr, out: `${stdout}\n${stderr}` })
        })
      }),
  }
}

export const crashed = (r: Run) => /Traceback \(most recent call last\)/.test(r.stderr)

export function makePdf(file: string, pages: string[][]): void {
  mkdirSync(dirname(file), { recursive: true })
  const code = `
import json, sys, fitz
pages = json.loads(sys.argv[2])
doc = fitz.open()
for lines in pages:
    page = doc.new_page(width=595, height=842)
    y = 60
    for line in lines:
        page.insert_text((50, y), line, fontname="japan", fontsize=10)
        y += 16
doc.save(sys.argv[1])
`
  const r = spawnSync('python3', ['-c', code, file, JSON.stringify(pages)], { encoding: 'utf8' })
  if (r.status !== 0) throw new Error(`PDF を作れない: ${r.stderr.slice(-300)}`)
}

export function pdfText(file: string): string[] {
  const r = spawnSync('python3', ['-c', 'import json,sys,fitz; print(json.dumps([p.get_text() for p in fitz.open(sys.argv[1])], ensure_ascii=False))', file], { encoding: 'utf8' })
  return JSON.parse(r.stdout)
}

export function pngSize(file: string): { width: number; height: number } {
  const b = new DataView(new Uint8Array(readFileSync(file)).buffer)
  return { width: b.getUint32(16), height: b.getUint32(20) }
}

export type Site = Record<string, { type: string; body: string | Buffer }>

export function pdfBytes(lines: string[]): Buffer {
  const dir = mkdtempSync(join(tmpdir(), 'uc041-pdf-'))
  temps.push(dir)
  makePdf(join(dir, 'x.pdf'), [lines])
  return readFileSync(join(dir, 'x.pdf'))
}

export const A = ['ア', 'イ', 'ウ', 'エ'] as const
export const extractedQ = (n: number, page: number, text = `問題文${n}として正しいものはどれか。`) => ({
  number: n, page, text, choices: { ア: `選択${n}ア`, イ: `選択${n}イ`, ウ: `選択${n}ウ`, エ: `選択${n}エ` },
  has_figure: false, figure_description: null, confidence: 'high', notes: null,
})

export function wordsPdf(s: Shadow41, rel: string, pages: [number, number, string][][]) {
  const code = `
import json, sys, fitz
doc = fitz.open()
for words in json.loads(sys.argv[2]):
    p = doc.new_page(width=595, height=842)
    for x, y, t in words:
        p.insert_text((x, y), t, fontname="japan", fontsize=9)
import os
os.makedirs(os.path.dirname(sys.argv[1]), exist_ok=True)
doc.save(sys.argv[1])`
  const r = spawnSync('python3', ['-c', code, s.path(rel), JSON.stringify(pages)], { encoding: 'utf8' })
  if (r.status !== 0) throw new Error(r.stderr)
}
export function ipAnswerPdf(s: Shadow41, rel: string, answer: (n: number) => string) {
  const w: [number, number, string][] = [[309, 119, '公開問題'], [369, 119, '解答例'], [96, 119, '令和6年度'], [204, 119, 'ITパスポート試験'], [101, 155, '問番号'], [152, 155, '正解']]
  for (let n = 1; n <= 100; n++) {
    const col = Math.floor((n - 1) / 25)
    const row = (n - 1) % 25
    w.push([101 + col * 102, 175 + row * 20, `問${n}`], [152 + col * 102, 175 + row * 20, answer(n)])
  }
  wordsPdf(s, rel, [w])
}
export function apAnswerPdf(s: Shadow41, rel: string, answer: (n: number) => string, field: (n: number) => string) {
  const w: [number, number, string][] = [[85, 102, '令和6年度 春期 応用情報技術者試験 解答例'], [85, 138, '午前試験'], [91, 155, '問番号'], [131, 155, '正解'], [159, 155, '分野']]
  for (let n = 1; n <= 80; n++) {
    const col = Math.floor((n - 1) / 20)
    const row = (n - 1) % 20
    w.push([97 + col * 120, 170 + row * 18, `問${n}`], [135 + col * 120, 170 + row * 18, answer(n)], [163 + col * 120, 170 + row * 18, field(n)])
  }
  wordsPdf(s, rel, [w])
}
export type SylItem = { no: number; name: string; terms: string[] }
export type SylPage = { field: string; major: [number, string]; middle: [number, string]; items: SylItem[] }
export function syllabusPdf(s: Shadow41, rel: string, pages: SylPage[], footer: (i: number) => string) {
  makePdf(
    s.path(rel),
    pages.map((p, i) => [
      footer(i + 1),
      'Copyright(c) Information-technology Promotion Agency, Japan. All rights reserved 2026',
      `${p.field} `,
      ' ',
      `大分類${p.major[0]}：${p.major[1]} 中分類${p.middle[0]}：${p.middle[1]}`,
      ' ',
      ...p.items.flatMap((it) => [`${it.no}. ${it.name} `, '【目標】 ', '➢ 基本的な考え方を理解する。', ' ', '(1) 小見出し ', '・内容の説明', `用語例 ${it.terms.join('，')} `, ' ']),
    ]),
  )
}
export function ipSyllabusPages(): SylPage[] {
  const fields = ['ストラテジ系', 'マネジメント系', 'テクノロジ系']
  const pages: SylPage[] = []
  let item = 1
  for (let m = 1; m <= 23; m++) {
    const major = Math.min(9, Math.ceil((m * 9) / 23))
    const count = m <= 17 ? 3 : 2
    const items: SylItem[] = Array.from({ length: count }, () => {
      const no = item++
      return { no, name: `項目名${no}`, terms: [`用語${no}の一`, `用語${no}の二`] }
    })
    pages.push({ field: fields[Math.floor((major - 1) / 3)], major: [major, `大分類名${major}`], middle: [m, `中分類名${m}`], items })
  }
  return pages
}


export type LocalDistributor = {
  origin: string
  requests: string[]
  site: Site
  close: () => Promise<void>
}

export async function localDistributor(site: Site, port = 0): Promise<LocalDistributor> {
  const requests: string[] = []
  const server = createHttpServer((req, res) => {
    const path = (req.url ?? '/').split('?')[0]
    requests.push(path)
    const page = site[path]
    if (!page) {
      res.writeHead(404, { 'content-type': 'text/plain' }).end('not found')
      return
    }
    res.writeHead(200, { 'content-type': page.type }).end(page.body)
  })
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject)
    server.listen(port, '127.0.0.1', () => resolve())
  })
  const actual = (server.address() as AddressInfo).port
  return { origin: `http://127.0.0.1:${actual}`, requests, site, close: () => new Promise((resolve) => server.close(() => resolve())) }
}

export async function refusingProxy(): Promise<{ env: Record<string, string>; refused: string[]; close: () => Promise<void> }> {
  const refused: string[] = []
  const proxy = createHttpServer((req, res) => {
    refused.push(String(req.url ?? ''))
    res.writeHead(403).end()
  })
  proxy.on('connect', (req: IncomingMessage, socket: Socket) => {
    refused.push(`https://${String(req.url ?? '').replace(/:443$/, '')}`)
    socket.end('HTTP/1.1 403 Forbidden\r\n\r\n')
  })
  await new Promise<void>((resolve) => proxy.listen(0, '127.0.0.1', resolve))
  const url = `http://127.0.0.1:${(proxy.address() as AddressInfo).port}`
  return { env: { HTTPS_PROXY: url, https_proxy: url, HTTP_PROXY: url, http_proxy: url }, refused, close: () => new Promise((resolve) => proxy.close(() => resolve())) }
}

export const htmlPage = (links: string[]) => ({
  type: 'text/html; charset=utf-8',
  body: `<!doctype html><html><body><ul>${links.map((l) => `<li><a href="${l}">${l.split('/').pop()}</a></li>`).join('')}</ul></body></html>`,
})

export const LOCAL_NO_PROXY = { NO_PROXY: '127.0.0.1,localhost', no_proxy: '127.0.0.1,localhost' }
export function ipSite(rounds: string[]): Site {
  const names = rounds.flatMap((r) => [`${r}_ip_qs.pdf`, `${r}_ip_ans.pdf`])
  return {
    '/JitesCbt/html/openinfo/questions.html': htmlPage(names.map((n) => `./pdf/questions/${n}`)),
    ...Object.fromEntries(names.map((n) => [`/JitesCbt/html/openinfo/pdf/questions/${n}`, { type: 'application/pdf', body: pdfBytes([n]) }])),
  }
}
export function apSite(years: Record<string, string[]>): Site {
  const Y = '/shiken/mondai-kaiotu/'
  const site: Site = { [`${Y}index.html`]: htmlPage(Object.keys(years).map((y) => `${Y}${y}.html`)) }
  for (const [year, rounds] of Object.entries(years)) {
    const names = rounds.flatMap((r) => [`${r}_ap_am_qs.pdf`, `${r}_ap_am_ans.pdf`])
    site[`${Y}${year}.html`] = htmlPage(names.map((n) => `${Y}att/${n}`))
    for (const n of names) site[`${Y}att/${n}`] = { type: 'application/pdf', body: pdfBytes([n]) }
  }
  return site
}

export function apPmSite(years: Record<string, string[]>, exam: 'ap' | 'fe' = 'ap', noReview: string[] = []): Site {
  const Y = exam === 'ap' ? '/shiken/mondai-kaiotu/' : '/shiken/mondai-kaiotu/fe/'
  const site: Site = { [`${Y}index.html`]: htmlPage(Object.keys(years).map((y) => `${Y}${y}.html`)) }
  for (const [year, rounds] of Object.entries(years)) {
    const names = rounds.flatMap((r) => [
      `${r}_${exam}_am_qs.pdf`, `${r}_${exam}_am_ans.pdf`, `${r}_${exam}_pm_qs.pdf`, `${r}_${exam}_pm_ans.pdf`,
      ...(noReview.includes(r) ? [] : [`${r}_${exam}_pm_cmnt.pdf`]),
    ])
    site[`${Y}${year}.html`] = htmlPage(names.map((n) => `${Y}att/${n}`))
    for (const n of names) site[`${Y}att/${n}`] = { type: 'application/pdf', body: pdfBytes([n]) }
  }
  return site
}

export const IP_PDFS = 'data/ip/pdfs'
export const AP_PDFS = 'data/ap/pdfs'
export const AP_PAGES = 'data/ap/pages'
