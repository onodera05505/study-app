import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { Link, useParams } from 'react-router-dom'
import { BackLink } from '../components/BackLink'
import { PmBody, PmCitation } from '../components/PmCaseBody'
import { PmItems } from '../components/PmItems'
import { PmWorkspace } from '../components/PmWorkspace'
import { isNotFound, readPmCase, startPmAttempt, type PmAttempt, type PmCase as PmCaseData } from '../lib/pmApi'

type View = 'body' | 'items'

function useBelowHeader() {
  const ref = useRef<HTMLDivElement | null>(null)
  useEffect(() => {
    const el = ref.current!
    const header = document.querySelector<HTMLElement>('.header')
    const place = () => {
      el.style.setProperty('--pm-top', `${Math.max(0, Math.round(header?.getBoundingClientRect().bottom ?? 0))}px`)
      el.style.setProperty('--pm-header-h', `${header?.offsetHeight ?? 0}px`)
    }
    place()
    window.addEventListener('scroll', place, { passive: true })
    window.addEventListener('resize', place)
    header?.addEventListener('transitionend', place)
    return () => {
      window.removeEventListener('scroll', place)
      window.removeEventListener('resize', place)
      header?.removeEventListener('transitionend', place)
    }
  }, [])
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
  const ref = useBelowHeader()
  const [view, setView] = useState<View>('body')
  const bodyRef = useRef<HTMLDivElement | null>(null)
  const itemsRef = useRef<HTMLDivElement | null>(null)

  function jump(v: View) {
    setView(v)
    ;(v === 'body' ? bodyRef : itemsRef).current?.scrollIntoView?.({ block: 'start' })
  }

  return (
    <div ref={ref} className="pm-split">
      <PmCaseTabs view={view} onView={jump} />
      <div ref={bodyRef} className="pm-pane pm-pane-body">
        {body}
      </div>
      <div ref={itemsRef} className="pm-pane pm-pane-items">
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
