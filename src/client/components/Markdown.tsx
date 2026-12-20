import { Fragment, useState, type ReactNode } from 'react'
import { TermPop } from './TermPop'

type Block =
  | { kind: 'heading'; text: string }
  | { kind: 'paragraph'; text: string }
  | { kind: 'ul'; items: string[] }
  | { kind: 'ol'; items: string[] }
  | { kind: 'table'; head: string[] | null; rows: string[][] }
  | { kind: 'image'; src: string; caption: string }

const HEADING = /^###\s+(.*\S)\s*$/
const BULLET = /^[-*]\s+(.*\S)\s*$/
const NUMBER = /^\d+[.)]\s+(.*\S)\s*$/
const IMAGE = /^!\[((?:[^\]]|\](?!\())*)\]\(([^)\s]+)\)$/
const FIGURE_PREFIX = '/figures/materials/'
const DELIM_CELL = /^:?-+:?$/

function cells(line: string): string[] {
  let s = line
  if (s.startsWith('|')) s = s.slice(1)
  if (s.endsWith('|')) s = s.slice(0, -1)
  return s.split('|').map((c) => c.trim())
}

function isRow(line: string): boolean {
  if (!line.includes('|')) return false
  if (!line.startsWith('|') && (BULLET.test(line) || NUMBER.test(line))) return false
  return cells(line).length >= 2
}

function isDelimiter(row: string[]): boolean {
  return row.length >= 2 && row.every((c) => DELIM_CELL.test(c))
}

function parse(src: string): Block[] {
  const blocks: Block[] = []
  const lines = src.split('\n')
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim()
    if (!line) continue

    const heading = HEADING.exec(line)
    if (heading) {
      blocks.push({ kind: 'heading', text: heading[1] })
      continue
    }

    const image = IMAGE.exec(line)
    if (image && image[2].startsWith(FIGURE_PREFIX)) {
      blocks.push({ kind: 'image', src: image[2], caption: image[1] })
      continue
    }

    if (isRow(line)) {
      const rows: string[][] = []
      let j = i
      while (j < lines.length && isRow(lines[j].trim())) {
        rows.push(cells(lines[j].trim()))
        j++
      }
      if (rows.length >= 2) {
        const head = isDelimiter(rows[1]) ? rows[0] : null
        const body = head ? rows.slice(2) : rows
        blocks.push({ kind: 'table', head, rows: body })
        i = j - 1
        continue
      }
    }

    const bullet = BULLET.exec(line)
    const number = bullet ? null : NUMBER.exec(line)
    if (bullet || number) {
      const kind = bullet ? 'ul' : 'ol'
      const item = (bullet ?? number)![1]
      const last = blocks[blocks.length - 1]
      if (last && last.kind === kind) last.items.push(item)
      else blocks.push({ kind, items: [item] } as Block)
      continue
    }

    blocks.push({ kind: 'paragraph', text: line })
  }
  return blocks
}

const INLINE = String.raw`\*\*(.+?)\*\*|\[\[([^\[\]\n]+)\]\]`
const INLINE_WITH_CODE = '`([^`\\n]+)`|' + INLINE

function inline(text: string, code = false): ReactNode {
  const pattern = new RegExp(code ? INLINE_WITH_CODE : INLINE, 'g')
  const offset = code ? 1 : 0
  const out: ReactNode[] = []
  let last = 0
  let mo: RegExpExecArray | null
  while ((mo = pattern.exec(text)) !== null) {
    if (mo.index > last) {
      out.push(<Fragment key={out.length}>{text.slice(last, mo.index)}</Fragment>)
    }
    if (code && mo[1] !== undefined) out.push(<code key={out.length}>{mo[1]}</code>)
    else if (mo[1 + offset] !== undefined) out.push(<b key={out.length}>{inline(mo[1 + offset], code)}</b>)
    else out.push(<TermPop key={out.length} term={mo[2 + offset]} />)
    last = mo.index + mo[0].length
  }
  if (last < text.length) out.push(<Fragment key={out.length}>{text.slice(last)}</Fragment>)
  return out
}

export function Inline({ text, code }: { text: string; code?: boolean }) {
  return <>{inline(text, code)}</>
}

function Table({ head, rows, code }: { head: string[] | null; rows: string[][]; code: boolean }) {
  return (
    <div className="table-wrap">
      <table className="md-table">
        {head && (
          <thead>
            <tr>
              {head.map((c, i) =>
                c ? (
                  <th key={i}>{inline(c, code)}</th>
                ) : (
                  <td key={i} aria-hidden="true" />
                ),
              )}
            </tr>
          </thead>
        )}
        <tbody>
          {rows.map((row, i) => (
            <tr key={i}>
              {row.map((c, j) => (
                <td key={j}>{inline(c, code)}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

function MdFigure({ src, caption }: { src: string; caption: string }) {
  const [zoomed, setZoomed] = useState(false)
  return (
    <figure className={`md-figure ${zoomed ? 'zoomed' : ''}`}>
      <button
        type="button"
        className="figure-zoom"
        onClick={() => setZoomed((v) => !v)}
        aria-label={zoomed ? '図を画面幅に合わせる' : '図を原寸で表示する'}
      >
        <img src={src} alt="" loading="lazy" />
      </button>
      {caption && <figcaption>{caption}</figcaption>}
      <p className="figure-hint" aria-hidden="true">
        {zoomed ? 'タップで画面幅に戻す（横にスクロールできます）' : 'タップで拡大'}
      </p>
    </figure>
  )
}

export function Markdown({ source, className, code = false }: { source: string; className?: string; code?: boolean }) {
  const blocks = parse(source)
  return (
    <div className={`md ${className ?? ''}`}>
      {blocks.map((b, i) => {
        if (b.kind === 'heading') return <h3 key={i}>{inline(b.text, code)}</h3>
        if (b.kind === 'paragraph') return <p key={i}>{inline(b.text, code)}</p>
        if (b.kind === 'table') return <Table key={i} head={b.head} rows={b.rows} code={code} />
        if (b.kind === 'image') return <MdFigure key={i} src={b.src} caption={b.caption} />
        const items = b.items.map((item, j) => <li key={j}>{inline(item, code)}</li>)
        return b.kind === 'ul' ? <ul key={i}>{items}</ul> : <ol key={i}>{items}</ol>
      })}
    </div>
  )
}
