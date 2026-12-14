import { useState } from 'react'

type FigBlock =
  | { kind: 'text'; text: string }
  | { kind: 'code'; text: string }
  | { kind: 'table'; head: string[] | null; rows: string[][] }

const DELIM_CELL = /^:?-+:?$/

function cells(line: string): string[] {
  let s = line.trim()
  if (s.startsWith('|')) s = s.slice(1)
  if (s.endsWith('|')) s = s.slice(0, -1)
  return s.split('|').map((c) => c.trim())
}

function isRow(line: string): boolean {
  return line.trim().startsWith('|')
}

function isDelimiter(row: string[]): boolean {
  return row.length >= 1 && row.every((c) => DELIM_CELL.test(c))
}

function isFence(line: string): boolean {
  return line.trim().startsWith('```')
}

function trimBlank(lines: string[]): string[] {
  let a = 0
  let b = lines.length
  while (a < b && !lines[a].trim()) a++
  while (b > a && !lines[b - 1].trim()) b--
  return lines.slice(a, b)
}

export function parseFigureDescription(src: string): FigBlock[] {
  const blocks: FigBlock[] = []
  const lines = src.split('\n')
  let text: string[] = []

  const flushText = () => {
    const body = trimBlank(text)
    if (body.length) blocks.push({ kind: 'text', text: body.join('\n') })
    text = []
  }

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]

    if (isFence(line)) {
      let j = i + 1
      while (j < lines.length && !isFence(lines[j])) j++
      if (j < lines.length) {
        flushText()
        blocks.push({ kind: 'code', text: trimBlank(lines.slice(i + 1, j)).join('\n') })
        i = j
        continue
      }
      text.push(line)
      continue
    }

    if (isRow(line)) {
      let j = i
      const rows: string[][] = []
      while (j < lines.length && isRow(lines[j])) {
        rows.push(cells(lines[j]))
        j++
      }
      const head = rows.length >= 2 && isDelimiter(rows[1]) ? rows[0] : null
      const body = head ? rows.slice(2) : rows
      const width = Math.max(...rows.map((r) => r.length))
      const filled = rows.some((r) => r.some((c) => c))
      if (filled && width >= 1 && (head || body.length >= 1)) {
        flushText()
        blocks.push({
          kind: 'table',
          head: head ? pad(head, width) : null,
          rows: body.map((r) => pad(r, width)),
        })
        i = j - 1
        continue
      }
      for (let k = i; k < j; k++) text.push(lines[k])
      i = j - 1
      continue
    }

    text.push(line)
  }
  flushText()
  return blocks
}

function pad(row: string[], width: number): string[] {
  return row.length >= width ? row : [...row, ...Array(width - row.length).fill('')]
}

function FigTable({ head, rows }: { head: string[] | null; rows: string[][] }) {
  return (
    <div className="table-wrap">
      <table className="fig-table">
        {head && (
          <thead>
            <tr>
              {head.map((c, i) => (c ? <th key={i}>{c}</th> : <td key={i} aria-hidden="true" />))}
            </tr>
          </thead>
        )}
        <tbody>
          {rows.map((row, i) => (
            <tr key={i}>
              {row.map((c, j) => (
                <td key={j}>{c}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

function Description({ source }: { source: string }) {
  const blocks = parseFigureDescription(source)
  return (
    <>
      {blocks.map((b, i) => {
        if (b.kind === 'table') return <FigTable key={i} head={b.head} rows={b.rows} />
        if (b.kind === 'code') return <pre key={i} className="fig-code">{b.text}</pre>
        return (
          <div key={i} className="fig-text">
            {b.text}
          </div>
        )
      })}
    </>
  )
}

export function Figure({
  hasFigure,
  description,
  image,
}: {
  hasFigure: boolean | number
  description: string | null
  image?: string | null
}) {
  const [zoomed, setZoomed] = useState(false)
  const [openDescription, setOpenDescription] = useState(false)

  if (!hasFigure) return null
  return (
    <>
      {image && (
        <figure className={`figure-image ${zoomed ? 'zoomed' : ''}`}>
          <button
            type="button"
            className="figure-zoom"
            onClick={() => setZoomed((v) => !v)}
            aria-label={zoomed ? '図を画面幅に合わせる' : '図を原寸で表示する'}
          >
            <img src={image} alt="問題の図" />
          </button>
          <figcaption className="figure-hint">
            {zoomed ? 'タップで画面幅に戻す（横にスクロールできます）' : 'タップで拡大'}
          </figcaption>
        </figure>
      )}
      {description &&
        (image ? (
          <>
            <div className="btn-row">
              <button
                className="btn"
                onClick={() => setOpenDescription((v) => !v)}
                aria-expanded={openDescription}
              >
                {openDescription ? '図の書き起こしを閉じる' : '図の書き起こし（読み上げ・検索用）'}
              </button>
            </div>
            {openDescription && (
              <div className="figure">
                <Description source={description} />
              </div>
            )}
          </>
        ) : (
          <div className="figure">
            <Description source={description} />
          </div>
        ))}
    </>
  )
}
