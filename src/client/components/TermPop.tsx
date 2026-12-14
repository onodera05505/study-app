import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Link } from 'react-router-dom'
import { useGlossary } from '../lib/glossary'

type Pos = { top: number; left: number }

export function shortTerm(term: string): string {
  const m = term.match(/^(.+?)\s*[（(].*[）)]$/)
  return m ? m[1] : term
}

const keepFormCache = new WeakMap<Map<string, unknown>, Set<string>>()

function termsKeepingParen(glossary: Map<string, unknown>): Set<string> {
  const hit = keepFormCache.get(glossary)
  if (hit) return hit
  const byShort = new Map<string, string[]>()
  for (const t of glossary.keys()) {
    const s = shortTerm(t)
    byShort.set(s, [...(byShort.get(s) ?? []), t])
  }
  const keep = new Set<string>()
  for (const group of byShort.values()) {
    if (group.length < 2) continue
    for (const t of group) if (shortTerm(t) !== t) keep.add(t)
  }
  keepFormCache.set(glossary, keep)
  return keep
}

export function displayTerm(term: string, glossary: Map<string, unknown>): string {
  return termsKeepingParen(glossary).has(term) ? term : shortTerm(term)
}

export function TermPop({ term }: { term: string }) {
  const glossary = useGlossary()
  const [open, setOpen] = useState(false)
  const [pos, setPos] = useState<Pos | null>(null)
  const cardRef = useRef<HTMLDivElement>(null)
  const btnRef = useRef<HTMLButtonElement>(null)

  const place = useCallback(() => {
    const btn = btnRef.current
    if (!btn) return
    const b = btn.getBoundingClientRect()
    const card = cardRef.current
    const margin = 8
    const gap = 6
    const w = card?.offsetWidth ?? 0
    const h = card?.offsetHeight ?? 0
    let left = b.left
    if (w) left = Math.max(margin, Math.min(left, window.innerWidth - margin - w))
    let top = b.bottom + gap
    if (h && top + h > window.innerHeight - margin && b.top - gap - h > margin) {
      top = b.top - gap - h
    }
    setPos((prev) =>
      prev && prev.top === top && prev.left === left ? prev : { top, left },
    )
  }, [])

  useLayoutEffect(() => {
    if (open) place()
  })

  useEffect(() => {
    if (!open) return
    const onDown = (e: Event) => {
      const t = e.target as Node
      if (btnRef.current?.contains(t) || cardRef.current?.contains(t)) return
      setOpen(false)
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpen(false)
        btnRef.current?.focus()
      }
    }
    document.addEventListener('pointerdown', onDown)
    document.addEventListener('keydown', onKey)
    window.addEventListener('scroll', place, true)
    window.addEventListener('resize', place)
    return () => {
      document.removeEventListener('pointerdown', onDown)
      document.removeEventListener('keydown', onKey)
      window.removeEventListener('scroll', place, true)
      window.removeEventListener('resize', place)
    }
  }, [open, place])

  const entry = glossary?.get(term)
  if (!entry) return <>{term}</>

  return (
    <>
      <button
        type="button"
        ref={btnRef}
        className="term-btn"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        title={term}
      >
        {displayTerm(term, glossary!)}
      </button>
      {open &&
        createPortal(
          <div
            className="term-card"
            ref={cardRef}
            role="dialog"
            aria-label={entry.term}
            style={{ top: pos?.top ?? -9999, left: pos?.left ?? -9999 }}
          >
            <b>{entry.term}</b>
            <span className="term-brief">{entry.brief}</span>
            {entry.topicId !== null && (
              <Link
                className="term-link"
                to={`/topics/${entry.topicId}`}
                onClick={() => setOpen(false)}
              >
                この論点を学ぶ →
              </Link>
            )}
          </div>,
          document.body,
        )}
    </>
  )
}
