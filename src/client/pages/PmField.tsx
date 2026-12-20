import { useCallback, useEffect, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { BackLink } from '../components/BackLink'
import { Markdown } from '../components/Markdown'
import { isNotFound, readPmFieldGuide, type PmFieldGuide } from '../lib/pmApi'

export function PmField() {
  const { code = '' } = useParams()
  const [data, setData] = useState<PmFieldGuide | null>(null)
  const [error, setError] = useState('')
  const [notFound, setNotFound] = useState(false)

  const load = useCallback(() => {
    setError('')
    setNotFound(false)
    setData(null)
    readPmFieldGuide(code)
      .then(setData)
      .catch((e) => {
        if (isNotFound(e)) setNotFound(true)
        else setError(e.message)
      })
  }, [code])

  useEffect(() => {
    load()
  }, [load])

  const back = <BackLink to="/pm" label="午後の分野の一覧に戻る" />

  if (notFound)
    return (
      <>
        {back}
        <h1>午後の分野</h1>
        <p className="notice">この午後の分野は見つかりません。</p>
      </>
    )
  if (error)
    return (
      <>
        {back}
        <h1>午後の分野</h1>
        <p className="error">{error}</p>
        <button className="btn" onClick={load}>
          再読み込み
        </button>
      </>
    )
  if (!data)
    return (
      <>
        {back}
        <p className="muted">読み込み中…</p>
      </>
    )

  return (
    <>
      {back}
      <h1>
        {data.field.name}
        {data.field.required && <span className="pm-required">必須</span>}
      </h1>

      <section className="pm-guide">
        <h2>解き方の教材</h2>
        {data.guide ? (
          <>
            <p className="unit-overview">{data.guide.overview}</p>
            <Markdown source={data.guide.body} code />
          </>
        ) : (
          <p className="muted">この午後の分野の解き方の教材はまだありません。</p>
        )}
      </section>

      <section>
        <h2>事例</h2>
        {data.cases.length === 0 ? (
          <p className="muted">この午後の分野の事例はまだありません。</p>
        ) : (
          <ul className="list">
            {data.cases.map((c) => (
              <li key={c.id}>
                <Link to={`/pm/cases/${encodeURIComponent(c.id)}`} className="row">
                  <span className="grow">
                    <span className="term">{c.title}</span>
                    <span className="meta">
                      出典：{c.citation}
                      {c.modified && <span className="modified-note">（一部改変）</span>}
                    </span>
                  </span>
                  {c.scored && <span className="pm-scored">済み</span>}
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>
    </>
  )
}
