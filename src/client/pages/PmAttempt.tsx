import { useCallback, useEffect, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { BackLink } from '../components/BackLink'
import { PmWorkspace } from '../components/PmWorkspace'
import { PmBody, PmFigures } from '../components/PmCaseBody'
import { PmCaseHead, PmCaseTabs } from './PmCase'
import { PM_STATUS_LABEL, formatPmTime, isNotFound, readPmAttempt, readPmCase, type PmAttempt as PmAttemptData, type PmCase } from '../lib/pmApi'

export function PmAttempt() {
  const { id = '' } = useParams()
  const [attempt, setAttempt] = useState<PmAttemptData | null>(null)
  const [kase, setKase] = useState<PmCase | null>(null)
  const [error, setError] = useState('')
  const [notFound, setNotFound] = useState(false)
  const [view, setView] = useState<'body' | 'items'>('items')

  const load = useCallback(() => {
    setError('')
    setNotFound(false)
    setAttempt(null)
    setKase(null)
    readPmAttempt(id)
      .then((a) => readPmCase(a.caseId).then((c) => {
        setKase(c)
        setAttempt(a)
      }))
      .catch((e) => {
        if (isNotFound(e)) setNotFound(true)
        else setError(e.message)
      })
  }, [id])

  useEffect(() => {
    load()
  }, [load])

  if (notFound)
    return (
      <>
        <BackLink to="/pm" label="午後の分野の一覧に戻る" />
        <h1>取り組み</h1>
        <p className="notice">この取り組みは見つかりません。</p>
      </>
    )
  if (error)
    return (
      <>
        <BackLink to="/pm" label="午後の分野の一覧に戻る" />
        <h1>取り組み</h1>
        <p className="error">{error}</p>
        <button className="btn" onClick={load}>
          再読み込み
        </button>
      </>
    )
  if (!attempt || !kase) return <p className="muted">読み込み中…</p>

  return (
    <>
      <PmCaseHead kase={kase} />
      <p className="pm-case-links">
        <Link to={`/pm/cases/${encodeURIComponent(kase.id)}/attempts`}>過去の取り組み</Link>
        {' · '}
        <Link to={`/pm/cases/${encodeURIComponent(kase.id)}`}>事例を開く</Link>
      </p>
      <p className="meta pm-attempt-meta">
        {PM_STATUS_LABEL[attempt.status]} · 始めた時刻 {formatPmTime(attempt.startedAt)}
      </p>
      <PmCaseTabs view={view} onView={setView} />
      <div hidden={view !== 'body'}>
        <PmBody body={kase.body} />
        <PmFigures figures={kase.figures} />
      </div>
      <div hidden={view !== 'items'}>
        {attempt.status === 'answering' ? (
          <p className="notice">この取り組みは答え中です。事例を開いて続きを答えてください。</p>
        ) : (
          <PmWorkspace key={attempt.id} kase={kase} attempt={attempt} onAttempt={setAttempt} />
        )}
      </div>
    </>
  )
}
