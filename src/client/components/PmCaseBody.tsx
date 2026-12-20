import { useState } from 'react'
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

export function PmBody({ body }: { body: string }) {
  const sections = sectionsOfBody(body)
  const headed = sections.map((s, i) => ({ ...s, anchor: `pm-sec-${i}` })).filter((s) => s.heading !== null)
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
          {s.text && <Markdown source={s.text} />}
        </section>
      ))}
    </>
  )
}

function PmFigureView({ figure }: { figure: PmCaseFigure }) {
  const [zoomed, setZoomed] = useState(false)
  return (
    <figure className={`pm-figure ${zoomed ? 'zoomed' : ''}`} id={`pm-fig-${figure.id}`}>
      <figcaption className="pm-figure-label">{figure.label}</figcaption>
      {figure.image && (
        <div className={`md-figure ${zoomed ? 'zoomed' : ''}`}>
          <button
            type="button"
            className="figure-zoom"
            onClick={() => setZoomed((v) => !v)}
            aria-label={zoomed ? `${figure.label}を画面幅に合わせる` : `${figure.label}を原寸で表示する`}
          >
            <img src={figure.image} alt={figure.description} loading="lazy" />
          </button>
          <p className="figure-hint" aria-hidden="true">
            {zoomed ? 'タップで画面幅に戻す（横にスクロールできます）' : 'タップで拡大'}
          </p>
        </div>
      )}
      {figure.tableMd && <Markdown source={figure.tableMd} className="pm-table" />}
      <p className="pm-figure-desc">{figure.description}</p>
    </figure>
  )
}

export function PmFigures({ figures }: { figures: PmCaseFigure[] }) {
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
