import { useCallback, useEffect, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { BackLink } from '../components/BackLink'
import { PmTallyLine } from '../components/PmWorkspace'
import { PM_STATUS_LABEL, formatPmTime, isNotFound, listPmAttempts, type PmAttemptRow } from '../lib/pmApi'

function linkOf(a: PmAttemptRow): string {
  return a.status === 'answering'
    ? `/pm/cases/${encodeURIComponent(a.caseId)}`
    : `/pm/attempts/${encodeURIComponent(a.id)}`
}

export function PmAttempts() {
  const { id = '' } = useParams()
  const [attempts, setAttempts] = useState<PmAttemptRow[] | null>(null)
  const [error, setError] = useState('')
  const [notFound, setNotFound] = useState(false)

  const load = useCallback(() => {
    setError('')
    setNotFound(false)
    setAttempts(null)
    listPmAttempts(id)
      .then((d) => setAttempts(d.attempts))
      .catch((e) => {
        if (isNotFound(e)) setNotFound(true)
        else setError(e.message)
      })
  }, [id])

  useEffect(() => {
    load()
  }, [load])

  return (
    <>
      <BackLink to={`/pm/cases/${encodeURIComponent(id)}`} label="事例に戻る" />
      <h1>過去の取り組み</h1>
      {attempts && attempts.length > 0 && (
        <p className="citation pm-citation">
          {attempts[0].caseTitle}（出典：{attempts[0].citation}）
        </p>
      )}

      {notFound && <p className="notice">この事例は見つかりません。</p>}
      {error && (
        <>
          <p className="error">{error}</p>
          <button className="btn" onClick={load}>
            再読み込み
          </button>
        </>
      )}
      {!error && !notFound && attempts === null && <p className="muted">読み込み中…</p>}
      {attempts && attempts.length === 0 && <p className="muted">この事例の取り組みはまだありません。</p>}

      {attempts && attempts.length > 0 && (
        <ul className="list">
          {attempts.map((a) => (
            <li key={a.id}>
              <Link to={linkOf(a)} className="row">
                <span className="grow">
                  <span className="term">{PM_STATUS_LABEL[a.status]}</span>
                  <span className="meta">始めた時刻 {formatPmTime(a.startedAt)}</span>
                </span>
                {a.tally && <PmTallyLine tally={a.tally} />}
              </Link>
            </li>
          ))}
        </ul>
      )}
    </>
  )
}
