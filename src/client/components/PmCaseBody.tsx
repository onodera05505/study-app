import { Fragment, useState } from 'react'
import { Markdown } from './Markdown'
import type { PmCaseFigure } from '../lib/pmApi'

type BodySection = { heading: string | null; text: string }

const HEADING = /^〔(.+)〕$/

export function sectionsOfBody(body: string): BodySection[] {
  const sections: BodySection[] = []
  let current: { heading: string | null; lines: string[] } = { heading: null, lines: [] }
  const flush = () => {
    const text = current.lines.join('\n').trim()
    if (current.heading !== null || text) sections.push({ heading: current.heading, text })
  }
  for (const line of body.split('\n')) {
    const mo = HEADING.exec(line.trim())
    if (mo) {
      flush()
      current = { heading: mo[1], lines: [] }
    } else current.lines.push(line)
  }
  flush()
  return sections
}

export function PmCitation({ citation, modified }: { citation: string; modified: boolean }) {
  return (
    <p className="citation pm-citation">
      出典：{citation}
      {modified && <span className="modified-note">（一部改変）</span>}
    </p>
  )
}

const LABEL_PARTS = /^(.*?)([0-9０-９]*)$/

const escapeRegExp = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

const SPACE = '[ 　]*'
const DIGITS = '([0-9０-９]+)'
const RANGE_SEPARATOR = '[〜～]'

const toNumber = (digits: string) =>
  Number(digits.replace(/[０-９]/g, (d) => String.fromCharCode(d.charCodeAt(0) - 0xfee0)))

function labelParts(label: string): { head: string; number: number | null } {
  const [, head, digits] = LABEL_PARTS.exec(label)!
  return { head, number: digits ? toNumber(digits) : null }
}

function mentionsSingly(text: string, label: string): boolean {
  const [, head, digits] = LABEL_PARTS.exec(label)!
  return new RegExp(`${escapeRegExp(head)}${SPACE}${digits}(?![0-9０-９])`).test(text)
}

function mentionsInRange(text: string, label: string): boolean {
  const { head, number } = labelParts(label)
  if (number === null || !head) return false
  const h = escapeRegExp(head)
  const range = new RegExp(
    `${h}${SPACE}${DIGITS}${SPACE}${RANGE_SEPARATOR}${SPACE}(?:${h}${SPACE})?${DIGITS}(?![0-9０-９])`,
    'g',
  )
  for (const mo of text.matchAll(range)) {
    const from = toNumber(mo[1])
    const to = toNumber(mo[2])
    if (Math.min(from, to) <= number && number <= Math.max(from, to)) return true
  }
  return false
}

function mentions(text: string, label: string): boolean {
  return mentionsSingly(text, label) || mentionsInRange(text, label)
}

function inNumberOrder(figures: PmCaseFigure[]): PmCaseFigure[] {
  const out = [...figures]
  const heads = new Set(figures.map((f) => labelParts(f.label).head))
  for (const head of heads) {
    const slots = out.flatMap((f, i) => (labelParts(f.label).head === head ? [i] : []))
    const sorted = slots
      .map((i) => out[i])
      .sort((a, b) => (labelParts(a.label).number ?? 0) - (labelParts(b.label).number ?? 0))
    slots.forEach((slot, k) => {
      out[slot] = sorted[k]
    })
  }
  return out
}

function placeFigures(
  sections: BodySection[],
  figures: PmCaseFigure[],
): { after: Map<string, PmCaseFigure[]>; rest: PmCaseFigure[] } {
  const paragraphs: { key: string; text: string }[] = []
  sections.forEach((s, i) =>
    paragraphsOf(s.text).forEach((text, j) => paragraphs.push({ key: `${i}-${j}`, text })),
  )
  const after = new Map<string, PmCaseFigure[]>()
  const rest: PmCaseFigure[] = []
  for (const f of figures) {
    const hit = paragraphs.find((p) => mentions(p.text, f.label))
    if (!hit) {
      rest.push(f)
      continue
    }
    const list = after.get(hit.key) ?? []
    list.push(f)
    after.set(hit.key, list)
  }
  for (const [key, list] of after) after.set(key, inNumberOrder(list))
  return { after, rest }
}

function paragraphsOf(text: string): string[] {
  return text
    .split(/\n[ \t\u3000]*\n/)
    .map((p) => p.trim())
    .filter((p) => p.length > 0)
}

function SectionText({ text, index, after }: { text: string; index: number; after: Map<string, PmCaseFigure[]> }) {
  const chunks: { text: string; figures: PmCaseFigure[] }[] = []
  let pending: string[] = []
  paragraphsOf(text).forEach((p, j) => {
    pending.push(p)
    const figs = after.get(`${index}-${j}`)
    if (figs) {
      chunks.push({ text: pending.join('\n\n'), figures: figs })
      pending = []
    }
  })
  if (pending.length > 0) chunks.push({ text: pending.join('\n\n'), figures: [] })
  return (
    <>
      {chunks.map((c, k) => (
        <Fragment key={k}>
          <Markdown source={c.text} />
          {c.figures.map((f) => (
            <PmFigureView key={f.id} figure={f} />
          ))}
        </Fragment>
      ))}
    </>
  )
}

export function PmBody({ body, figures }: { body: string; figures: PmCaseFigure[] }) {
  const sections = sectionsOfBody(body)
  const headed = sections.map((s, i) => ({ ...s, anchor: `pm-sec-${i}` })).filter((s) => s.heading !== null)
  const { after, rest } = placeFigures(sections, figures)
  return (
    <>
      {headed.length > 0 && (
        <nav className="pm-toc" aria-label="本文の目次">
          {headed.map((s) => (
            <a key={s.anchor} href={`#${s.anchor}`}>
              〔{s.heading}〕
            </a>
          ))}
        </nav>
      )}
      {sections.map((s, i) => (
        <section key={i} id={`pm-sec-${i}`} className="pm-section">
          {s.heading !== null && <h2>〔{s.heading}〕</h2>}
          {s.text && <SectionText text={s.text} index={i} after={after} />}
        </section>
      ))}
      <PmFigures figures={rest} />
    </>
  )
}

function PmFigureImage({ figure, image }: { figure: PmCaseFigure; image: string }) {
  const [zoomed, setZoomed] = useState(false)
  return (
    <div className={`md-figure pm-figure-image ${zoomed ? 'zoomed' : ''}`}>
      <button
        type="button"
        className="figure-zoom"
        onClick={() => setZoomed((v) => !v)}
        aria-label={zoomed ? `${figure.label}を画面幅に合わせる` : `${figure.label}を原寸で表示する`}
      >
        <img src={image} alt={figure.description} loading="lazy" />
      </button>
      <p className="figure-hint" aria-hidden="true">
        {zoomed ? 'タップで画面幅に戻す（横にスクロールできます）' : 'タップで拡大'}
      </p>
    </div>
  )
}

function PmFigureView({ figure }: { figure: PmCaseFigure }) {
  return (
    <figure className="pm-figure" id={`pm-fig-${figure.id}`}>
      <figcaption className="pm-figure-label">{figure.label}</figcaption>
      {figure.tableMd ? (
        <>
          <Markdown source={figure.tableMd} className="pm-table" />
          {figure.image && (
            <details className="pm-figure-more">
              <summary>原本の画像を開く</summary>
              <PmFigureImage figure={figure} image={figure.image} />
            </details>
          )}
        </>
      ) : (
        figure.image && <PmFigureImage figure={figure} image={figure.image} />
      )}
      <details className="pm-figure-more pm-figure-desc">
        <summary>{figure.label}の説明を読む</summary>
        <p>{figure.description}</p>
      </details>
    </figure>
  )
}

function PmFigures({ figures }: { figures: PmCaseFigure[] }) {
  if (figures.length === 0) return null
  return (
    <section className="pm-figures" aria-label="事例の図表">
      <h2>事例の図表</h2>
      {figures.map((f) => (
        <PmFigureView key={f.id} figure={f} />
      ))}
    </section>
  )
}
