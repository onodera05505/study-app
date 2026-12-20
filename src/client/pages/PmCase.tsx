import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from 'react'
import { Link, useParams } from 'react-router-dom'
import { BackLink } from '../components/BackLink'
import { PmBody, PmCitation } from '../components/PmCaseBody'
import { PmItems } from '../components/PmItems'
import { PmWorkspace } from '../components/PmWorkspace'
import { isNotFound, readPmCase, startPmAttempt, type PmAttempt, type PmCase as PmCaseData } from '../lib/pmApi'

type View = 'body' | 'items'

const TWO_COLUMNS = '(min-width: 1024px)'
const PANE_GAP_PX = 8

function twoColumnsQuery(): MediaQueryList | null {
  return window.matchMedia?.(TWO_COLUMNS) ?? null
}

function useTwoColumns(): boolean {
  const [two, setTwo] = useState(() => twoColumnsQuery()?.matches ?? false)
  useEffect(() => {
    const query = twoColumnsQuery()
    if (!query) return
    const follow = () => setTwo(query.matches)
    follow()
    query.addEventListener?.('change', follow)
    return () => query.removeEventListener?.('change', follow)
  }, [])
  return two
}

function paneMaxHeight(pane: HTMLElement, split: HTMLElement, headerBottom: number): number {
  const top = Math.max(pane.getBoundingClientRect().top, headerBottom + PANE_GAP_PX)
  const bottom = Math.min(window.innerHeight - PANE_GAP_PX, split.getBoundingClientRect().bottom)
  return Math.max(0, Math.floor(bottom - top))
}

function useFitPanes(panes: RefObject<HTMLDivElement | null>[], two: boolean) {
  const ref = useRef<HTMLDivElement | null>(null)
  useEffect(() => {
    const el = ref.current!
    const header = document.querySelector<HTMLElement>('.header')
    const place = () => {
      const headerBottom = Math.max(0, Math.round(header?.getBoundingClientRect().bottom ?? 0))
      el.style.setProperty('--pm-top', `${headerBottom}px`)
      el.style.setProperty('--pm-header-h', `${header?.offsetHeight ?? 0}px`)
      const fit = () => {
        let changed = false
        for (const pane of panes) {
          const node = pane.current
          if (!node) continue
          const next = two ? `${paneMaxHeight(node, el, headerBottom)}px` : ''
          if (node.style.maxHeight === next) continue
          node.style.maxHeight = next
          changed = true
        }
        return changed
      }
      let pass = 0
      while (pass < 3 && fit()) pass++
    }
    place()
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(place)
    if (header) observer?.observe(header)
    window.addEventListener('scroll', place, { passive: true })
    window.addEventListener('resize', place)
    header?.addEventListener('transitionend', place)
    return () => {
      observer?.disconnect()
      window.removeEventListener('scroll', place)
      window.removeEventListener('resize', place)
      header?.removeEventListener('transitionend', place)
    }
  }, [panes, two])
  return ref
}

function PmCaseTabs({ view, onView }: { view: View; onView: (v: View) => void }) {
  return (
    <div className="tabs pm-tabs" role="group" aria-label="本文と設問の切り替え">
      <button type="button" className={`btn ${view === 'body' ? 'active' : ''}`} aria-pressed={view === 'body'} onClick={() => onView('body')}>
        本文
      </button>
      <button type="button" className={`btn ${view === 'items' ? 'active' : ''}`} aria-pressed={view === 'items'} onClick={() => onView('items')}>
        設問
      </button>
    </div>
  )
}

export function PmSplit({ body, items }: { body: ReactNode; items: ReactNode }) {
  const [view, setView] = useState<View>('body')
  const bodyRef = useRef<HTMLDivElement | null>(null)
  const itemsRef = useRef<HTMLDivElement | null>(null)
  const panes = useMemo(() => [bodyRef, itemsRef], [])
  const two = useTwoColumns()
  const ref = useFitPanes(panes, two)

  function jump(v: View) {
    setView(v)
    ;(v === 'body' ? bodyRef : itemsRef).current?.scrollIntoView?.({ block: 'start' })
  }

  return (
    <div ref={ref} className="pm-split">
      {two ? null : <PmCaseTabs view={view} onView={jump} />}
      <div ref={bodyRef} className="pm-pane pm-pane-body" role="region" aria-label="本文">
        {body}
      </div>
      <div ref={itemsRef} className="pm-pane pm-pane-items" role="region" aria-label="設問">
        {items}
      </div>
    </div>
  )
}

export function PmCaseHead({ kase }: { kase: PmCaseData }) {
  return (
    <>
      <BackLink to={`/pm/fields/${encodeURIComponent(kase.field)}`} label="午後の分野に戻る" />
      <PmCitation citation={kase.citation} modified={kase.modified} />
      <h1>{kase.title}</h1>
    </>
  )
}

export function PmCase() {
  const { id = '' } = useParams()
  const [kase, setKase] = useState<PmCaseData | null>(null)
  const [error, setError] = useState('')
  const [notFound, setNotFound] = useState(false)
  const [attempt, setAttempt] = useState<PmAttempt | null>(null)
  const [starting, setStarting] = useState(false)
  const [startError, setStartError] = useState('')

  const load = useCallback(() => {
    setError('')
    setNotFound(false)
    setKase(null)
    setAttempt(null)
    readPmCase(id)
      .then(setKase)
      .catch((e) => {
        if (isNotFound(e)) setNotFound(true)
        else setError(e.message)
      })
  }, [id])

  useEffect(() => {
    load()
  }, [load])

  function start() {
    if (starting) return
    setStarting(true)
    setStartError('')
    startPmAttempt(id)
      .then(setAttempt)
      .catch((e) => setStartError(e.message))
      .finally(() => setStarting(false))
  }

  if (notFound)
    return (
      <>
        <BackLink to="/pm" label="午後の分野の一覧に戻る" />
        <h1>事例</h1>
        <p className="notice">この事例は見つかりません。</p>
      </>
    )
  if (error)
    return (
      <>
        <BackLink to="/pm" label="午後の分野の一覧に戻る" />
        <h1>事例</h1>
        <p className="error">{error}</p>
        <button className="btn" onClick={load}>
          再読み込み
        </button>
      </>
    )
  if (!kase) return <p className="muted">読み込み中…</p>

  return (
    <>
      <PmCaseHead kase={kase} />
      <p className="pm-case-links">
        <Link to={`/pm/cases/${encodeURIComponent(kase.id)}/attempts`}>過去の取り組み</Link>
      </p>
      <PmSplit
        body={<PmBody body={kase.body} figures={kase.figures} />}
        items={
          attempt ? (
            <PmWorkspace key={attempt.id} kase={kase} attempt={attempt} onAttempt={setAttempt} />
          ) : (
            <>
              <PmItems items={kase.items} answers={{}} citation={kase.citation} showAnswers={false} />
              {startError && (
                <p className="error" role="alert">
                  {startError}
                </p>
              )}
              <div className="btn-row pm-actions">
                <button
                  type="button"
                  className="btn btn-primary"
                  disabled={starting}
                  onClick={start}
                  data-testid="startPmAttempt"
                >
                  {kase.openAttemptId ? '続きから答える' : '答え始める'}
                </button>
              </div>
            </>
          )
        }
      />
    </>
  )
}
