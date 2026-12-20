import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { BackLink } from '../components/BackLink'
import { listPmFields, type PmFieldRow } from '../lib/pmApi'

export function PmFields() {
  const [fields, setFields] = useState<PmFieldRow[] | null>(null)
  const [error, setError] = useState('')

  const load = useCallback(() => {
    setError('')
    setFields(null)
    listPmFields()
      .then((d) => setFields(d.fields))
      .catch((e) => setError(e.message))
  }, [])

  useEffect(() => {
    load()
  }, [load])

  return (
    <>
      <BackLink to="/" label="ホームに戻る" />
      <h1>午後</h1>
      <p className="lead">午後の分野を選んで、解き方の教材を読み、事例に答えます。</p>

      {error && (
        <>
          <p className="error">{error}</p>
          <button className="btn" onClick={load}>
            再読み込み
          </button>
        </>
      )}
      {!error && fields === null && <p className="muted">読み込み中…</p>}

      {fields && (
        <ul className="list pm-fields">
          {fields.map((f) => (
            <li key={f.code}>
              <Link to={`/pm/fields/${encodeURIComponent(f.code)}`} className="row">
                <span className="grow">
                  <span className="term">
                    {f.name}
                    {f.required && <span className="pm-required">必須</span>}
                  </span>
                  <span className="meta">
                    事例 {f.caseCount} · 自己採点を終えた事例 {f.scoredCaseCount}
                    {f.goodRate !== null && ` · ○ の割合 ${Math.round(f.goodRate * 100)}%`}
                  </span>
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </>
  )
}
