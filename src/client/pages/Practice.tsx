import { useCallback, useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { api, apiCached } from '../lib/api'
import type { Field } from '../lib/api'
import { discardCurrentSession } from '../lib/discardCurrent'
import { exam } from '../exam'

type Category = {
  middleNo: number
  middle: string
  field: string
  topics: number
  questions: number
  understood: number
}

type Current = {
  session: {
    id: string
    kind: string
    scopeLabel: string
    questionCount: number
    answered: number
  } | null
}

export function Practice() {
  const [fields, setFields] = useState<Field[] | null>(null)
  const [catField, setCatField] = useState<string | null>(null)
  const [categories, setCategories] = useState<Category[] | null>(null)
  const [categoriesError, setCategoriesError] = useState('')
  const [current, setCurrent] = useState<Current['session']>(null)
  const [fieldsError, setFieldsError] = useState('')
  const [currentError, setCurrentError] = useState('')
  const [rejectedInProgress, setRejectedInProgress] = useState(false)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const askedField = useRef('')
  const navigate = useNavigate()

  const reload = useCallback(() => {
    setCurrentError('')
    api<Current>('/sessions/current')
      .then((d) => {
        setCurrent(d.session)
        setRejectedInProgress(false)
      })
      .catch((e) => setCurrentError(e.message))
  }, [])

  const loadFields = useCallback(() => {
    setFieldsError('')
    apiCached<{ fields: Field[] }>('/fields')
      .then((d) => setFields(d.fields))
      .catch((e) => setFieldsError(e.message))
  }, [])

  const loadCategories = useCallback((field: string) => {
    askedField.current = field
    setCategoriesError('')
    setCategories(null)
    apiCached<{ categories: Category[] }>(`/categories?field=${encodeURIComponent(field)}`)
      .then((d) => {
        if (askedField.current === field) setCategories(d.categories)
      })
      .catch((e) => {
        if (askedField.current === field) setCategoriesError(e.message)
      })
  }, [])

  useEffect(() => {
    loadFields()
    reload()
  }, [loadFields, reload])

  function selectField(field: string) {
    setCatField(field)
    loadCategories(field)
  }

  async function start(body: Record<string, unknown>) {
    setBusy(true)
    setError('')
    try {
      const s = await api<{ id: string }>('/sessions', { method: 'POST', body })
      navigate(`/sessions/${s.id}`)
    } catch (e: any) {
      setError(e.message)
      if (e.status === 409) setRejectedInProgress(true)
      reload()
    } finally {
      setBusy(false)
    }
  }

  async function discard() {
    if (!current) return
    setBusy(true)
    setError('')
    const r = await discardCurrentSession(current.answered)
    if (r === 'discarded') setCurrent(null)
    else if (typeof r === 'object') setError(r.error)
    setBusy(false)
  }

  return (
    <>
      <h1>練習テスト</h1>
      <p className="lead">
        範囲を絞って過去問を解きます。連続して正解した問題は、しばらく出題されません。
        同じ内容の問題は1問にまとめて出題します。
      </p>

      {current && (
        <div className="notice">
          進行中のテストがあります（{current.scopeLabel} / {current.answered}·{current.questionCount}問）。
          <div className="btn-row" style={{ marginTop: '0.6rem' }}>
            <button className="btn btn-primary" onClick={() => navigate(`/sessions/${current.id}`)}>
              再開する
            </button>
            <button className="btn" disabled={busy} onClick={discard}>
              破棄する
            </button>
          </div>
        </div>
      )}
      {currentError && (
        <div className="notice">
          <p className="error" style={{ margin: 0 }}>
            {currentError}
          </p>
          <p className="muted" style={{ margin: '0.2rem 0 0', fontSize: '0.85rem' }}>
            {rejectedInProgress
              ? '進行中のテストがあります。読み込み直すと、そのテストを再開するか破棄するかを選べます。'
              : '進行中のテストがあるかどうかは確認できていません。'}
          </p>
          <div className="btn-row" style={{ marginTop: '0.6rem' }}>
            <button className="btn" onClick={reload}>
              再読み込み
            </button>
          </div>
        </div>
      )}
      {error && <p className="error">{error}</p>}

      <h2>分野別演習</h2>
      {fieldsError && (
        <>
          <p className="error">{fieldsError}</p>
          <button className="btn" onClick={loadFields}>
            再読み込み
          </button>
        </>
      )}
      {fields === null && !fieldsError && <p className="muted">読み込み中…</p>}
      <div className="grid grid-3">
        {(fields ?? []).map((f) => (
          <button
            key={f.field}
            className="card"
            style={{ textAlign: 'left', cursor: 'pointer', font: 'inherit', color: 'inherit' }}
            disabled={busy || !!current}
            onClick={() => start({ kind: 'field', field: f.field, size: exam.practiceSize })}
          >
            <div className="term">{f.field}</div>
            <div className="muted" style={{ fontSize: '0.85rem' }}>
              {f.questions} 問から{exam.practiceSize}問
            </div>
          </button>
        ))}
      </div>

      <h2>カテゴリ別演習</h2>
      <p className="muted" style={{ marginTop: 0 }}>
        分野を選ぶと、その分野の単元が出ます。単元を選ぶとその範囲だけで{exam.practiceSize}問出題します。
      </p>
      <div className="chips">
        {(fields ?? []).map((f) => (
          <button
            key={f.field}
            type="button"
            className="chip-f"
            aria-pressed={catField === f.field}
            onClick={() => selectField(f.field)}
          >
            {f.field}
          </button>
        ))}
      </div>
      {catField && (
        <>
          {categoriesError && (
            <>
              <p className="error">{categoriesError}</p>
              <button className="btn" onClick={() => loadCategories(catField)}>
                再読み込み
              </button>
            </>
          )}
          {categories === null && !categoriesError && <p className="muted">読み込み中…</p>}
          {categories !== null && categories.length === 0 && (
            <p className="muted">この分野には単元がありません。</p>
          )}
          <div className="grid grid-3">
            {(categories ?? []).map((c) => (
              <button
                key={c.middleNo}
                className="card"
                style={{ textAlign: 'left', cursor: 'pointer', font: 'inherit', color: 'inherit' }}
                disabled={busy || !!current}
                onClick={() => start({ kind: 'middle', middleNo: c.middleNo, size: exam.practiceSize })}
              >
                <div className="term">{c.middle}</div>
                <div className="muted" style={{ fontSize: '0.85rem' }}>
                  {c.questions} 問から{exam.practiceSize}問
                </div>
              </button>
            ))}
          </div>
        </>
      )}

      <h2>弱点復習</h2>
      <div className="card">
        <p style={{ marginTop: 0 }}>
          これまでに間違えた問題を、直近のものから{exam.practiceSize}問出題します。
        </p>
        <button
          className="btn btn-primary"
          disabled={busy || !!current}
          onClick={() => start({ kind: 'review', size: exam.practiceSize })}
        >
          間違えた問題を復習する
        </button>
      </div>

      <h2>論点ドリル</h2>
      <div className="card">
        <p style={{ margin: 0 }}>
          個別の論点で練習するときは、学習画面で論点を開き「論点ドリルを始める」から始めてください。
        </p>
      </div>
    </>
  )
}
