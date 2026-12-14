import { exam } from '../exam'
import { useCallback, useEffect, useRef, useState } from 'react'
import { Link, useLocation, useNavigationType, useSearchParams } from 'react-router-dom'
import { BackLink } from '../components/BackLink'
import { STATUS_LABEL, api, apiCached } from '../lib/api'
import { FrequencyMark, StatusBadge, statusRowClass } from '../components/StatusBadge'
import type { Field, TopicRow, UnitStructure } from '../lib/api'
import { resumeGoneOf } from '../lib/resume'

type Category = {
  middleNo: number
  middle: string
  major: string
  field: string
  topics: number
  questions: number
  understood: number
}

const FIELD_ORDER = exam.fields

const STATUS_FILTERS = [0, 1, 2, 3]

type TopicSection = { key: string; name: string; description: string | null; rows: TopicRow[] }

function sectionsOf(topics: TopicRow[], structure: UnitStructure | null): TopicSection[] {
  if (structure) {
    const sections: TopicSection[] = structure.groups.map((g) => ({
      key: `g${g.no}`,
      name: g.name,
      description: g.description,
      rows: topics.filter((t) => t.groupNo === g.no),
    }))
    const known = new Set(structure.groups.map((g) => g.no))
    const rest = topics.filter((t) => t.groupNo === null || !known.has(t.groupNo))
    if (rest.length > 0) sections.push({ key: 'rest', name: '', description: null, rows: rest })
    return sections.filter((x) => x.rows.length > 0)
  }
  const sections: TopicSection[] = []
  for (const t of topics) {
    const key = `i${t.itemNo ?? t.itemName}`
    const last = sections[sections.length - 1]
    if (last && last.key === key) last.rows.push(t)
    else sections.push({ key, name: t.itemName, description: null, rows: [t] })
  }
  return sections
}

function TopicListRow({ t, showItem }: { t: TopicRow; showItem: boolean }) {
  return (
    <li>
      <Link to={`/topics/${t.id}`} className={statusRowClass(t.status)}>
        <span className="freq">
          <b>{t.questionCount}</b>
          <small>回</small>
          <FrequencyMark tier={t.frequencyTier} />
        </span>
        <span className="grow">
          <span className="term">{t.term}</span>
          {showItem && <span className="meta">{t.itemName}</span>}
        </span>
        <StatusBadge status={t.status} />
      </Link>
    </li>
  )
}

export function Topics() {
  const [params, setParams] = useSearchParams()
  const location = useLocation()
  const navigationType = useNavigationType()
  const resumeGone = navigationType === 'POP' ? null : resumeGoneOf(location.state)
  const [fields, setFields] = useState<Field[] | null>(null)
  const [categories, setCategories] = useState<Category[] | null>(null)
  const [topics, setTopics] = useState<TopicRow[] | null>(null)
  const [structure, setStructure] = useState<UnitStructure | null>(null)
  const [statuses, setStatuses] = useState<number[]>(STATUS_FILTERS)
  const [structError, setStructError] = useState('')
  const [topicsError, setTopicsError] = useState('')

  const field = params.get('field') ?? ''
  const middleNo = params.get('middleNo') ?? ''
  const category = categories?.find((c) => String(c.middleNo) === middleNo)

  const loadStructure = useCallback(() => {
    setStructError('')
    apiCached<{ fields: Field[] }>('/fields')
      .then((d) => setFields(d.fields))
      .catch((e) => setStructError(e.message))
    apiCached<{ categories: Category[] }>('/categories')
      .then((d) => setCategories(d.categories))
      .catch((e) => setStructError(e.message))
  }, [])

  useEffect(() => {
    loadStructure()
  }, [loadStructure])

  useEffect(() => {
    setStructure(null)
  }, [middleNo])

  const topicsRequest = useRef(0)

  const loadTopics = useCallback(() => {
    const request = ++topicsRequest.current
    if (!middleNo) return
    setTopicsError('')
    if (statuses.length === 0) {
      setTopics([])
      return
    }
    const p = new URLSearchParams()
    p.set('middleNo', middleNo)
    if (statuses.length < STATUS_FILTERS.length) p.set('status', statuses.join(','))
    setTopics(null)
    api<{ topics: TopicRow[]; structure: UnitStructure | null }>(`/topics?${p}`)
      .then((d) => {
        if (request !== topicsRequest.current) return
        setStructure(d.structure ?? null)
        setTopics(d.topics)
      })
      .catch((e) => {
        if (request !== topicsRequest.current) return
        setTopicsError(e.message)
      })
  }, [middleNo, statuses])

  useEffect(() => {
    loadTopics()
  }, [loadTopics])

  function setFilter(key: string, value: string) {
    const next = new URLSearchParams(params)
    if (value) next.set(key, value)
    else next.delete(key)
    if (key === 'field') next.delete('middleNo')
    setParams(next, { replace: true })
  }

  function toggleStatus(s: number) {
    setStatuses((cur) =>
      cur.includes(s) ? cur.filter((x) => x !== s) : [...cur, s].sort((a, b) => a - b),
    )
  }

  if (category) {
    const sections = topics ? sectionsOf(topics, structure) : []
    return (
      <>
        <BackLink to="/topics" label="単元の一覧に戻る" />
        <p className="crumb">
          {category.field} / {category.major}
        </p>
        <h1>{category.middle}</h1>
        <p className="lead">
          {category.topics} 論点 · {exam.words.questions} {category.questions} 問
        </p>

        {structure && <p className="unit-overview">{structure.overview}</p>}

        <div className="chips">
          <span className="chips-label">表示</span>
          {STATUS_FILTERS.map((s) => (
            <button
              key={s}
              type="button"
              className={`chip-f check ${statuses.includes(s) ? 'on' : ''}`}
              aria-pressed={statuses.includes(s)}
              onClick={() => toggleStatus(s)}
            >
              <i className={`box s${s}`} />
              {STATUS_LABEL[s]}
            </button>
          ))}
        </div>

        {sections.map((sec) => (
          <section key={sec.key} className="topic-group">
            {sec.name && (
              <div className="topic-group-head">
                <h2>{sec.name}</h2>
                {sec.description && <p>{sec.description}</p>}
              </div>
            )}
            <ul className="list">
              {sec.rows.map((t) => (
                <TopicListRow key={t.id} t={t} showItem={!!structure && t.itemName !== category.middle} />
              ))}
            </ul>
          </section>
        ))}

        <ul className="list">
          {topicsError && (
            <li>
              <p className="error">{topicsError}</p>
              <button className="btn" onClick={loadTopics}>
                再読み込み
              </button>
            </li>
          )}
          {topics === null && !topicsError && <li className="muted">読み込み中…</li>}
          {topics !== null && topics.length === 0 && !topicsError && (
            <li className="muted">
              {statuses.length === 0
                ? '表示する理解度を1つ以上選んでください。'
                : '該当する論点がありません。'}
              {statuses.length < STATUS_FILTERS.length && (
                <div className="btn-row" style={{ marginTop: '0.6rem' }}>
                  <button className="btn" onClick={() => setStatuses(STATUS_FILTERS)}>
                    すべて表示に戻す
                  </button>
                </div>
              )}
            </li>
          )}
        </ul>
      </>
    )
  }

  const shown = (categories ?? []).filter((c) => !field || c.field === field)
  const majors: { major: string; field: string; items: Category[] }[] = []
  for (const c of shown) {
    const last = majors[majors.length - 1]
    if (last && last.major === c.major && last.field === c.field) last.items.push(c)
    else majors.push({ major: c.major, field: c.field, items: [c] })
  }

  return (
    <>
      <h1>学習</h1>
      {resumeGone && (
        <p className="notice" role="status">
          {resumeGone.term
            ? `前回の続きの論点「${resumeGone.term}」が見つかりませんでした。単元から選び直してください。`
            : '前回の続きの論点が見つかりませんでした。単元から選び直してください。'}
        </p>
      )}
      <p className="lead">単元を選んで、その中の論点を順に読んでいきます。</p>

      <div className="chips">
        <button
          type="button"
          className="chip-f"
          aria-pressed={field === ''}
          onClick={() => setFilter('field', '')}
        >
          すべて
        </button>
        {FIELD_ORDER.filter((f) => (fields ?? []).some((x) => x.field === f)).map((f) => {
          const d = (fields ?? []).find((x) => x.field === f)!
          return (
            <button
              key={f}
              type="button"
              className="chip-f"
              aria-pressed={field === f}
              onClick={() => setFilter('field', f)}
            >
              {f.replace('系', '')}
              <small>
                {d.understood}/{d.topics}
              </small>
            </button>
          )
        })}
      </div>

      {fields && fields.length > 0 && (
        <div className="field-sums">
          {FIELD_ORDER.filter((f) => fields.some((x) => x.field === f)).map((f) => {
            const d = fields.find((x) => x.field === f)!
            const pct = (n: number) => `${(n / (d.topics || 1)) * 100}%`
            return (
              <div key={f} className="field-sum">
                <div className="fieldrow">
                  <span className="fn">{f.replace('系', '')}</span>
                  <span className="fb">
                    <span className="track">
                      <i className="t3" style={{ width: pct(d.understood) }} />
                      <i className="t2" style={{ width: pct(d.partly) }} />
                      <i className="t1" style={{ width: pct(d.untouched) }} />
                      <i className="t0" style={{ width: pct(d.unanswered ?? 0) }} />
                    </span>
                  </span>
                  <span className="fv">
                    論点 <b>{d.topics}</b> · {exam.words.questions} {d.questions}
                  </span>
                </div>
                <div className="legend">
                  <span>
                    <i style={{ background: 'var(--s3)' }} />
                    {STATUS_LABEL[3]} <b>{d.understood}</b>
                  </span>
                  <span>
                    <i style={{ background: 'var(--s2)' }} />
                    {STATUS_LABEL[2]} <b>{d.partly}</b>
                  </span>
                  <span>
                    <i style={{ background: 'var(--s1)' }} />
                    {STATUS_LABEL[1]} <b>{d.untouched}</b>
                  </span>
                  <span>
                    <i style={{ background: 'var(--s0)' }} />
                    {STATUS_LABEL[0]} <b>{d.unanswered ?? 0}</b>
                  </span>
                </div>
              </div>
            )
          })}
        </div>
      )}

      {structError && (
        <>
          <p className="error">{structError}</p>
          <button className="btn" onClick={loadStructure}>
            再読み込み
          </button>
        </>
      )}
      {!structError && categories === null && <p className="muted">読み込み中…</p>}

      {majors.map((m) => (
        <section key={`${m.field}-${m.major}`}>
          <div className="major-head">
            <b>{m.major}</b>
            <span>
              {m.items.reduce((n, c) => n + c.topics, 0)} 論点 ·{' '}
              {m.items.reduce((n, c) => n + c.questions, 0)} 問
            </span>
          </div>
          <div className="cats">
            {m.items.map((c) => (
              <Link key={c.middleNo} to={`/topics?middleNo=${c.middleNo}`} className="cat">
                <span className="n">{c.middle}</span>
                <span className="q">
                  <b>{c.topics}</b> 論点 · {c.questions} 問
                </span>
                <span className="u">
                  理解 <b>{c.understood}</b>/{c.topics}
                </span>
                <span className="track">
                  <i className="t3" style={{ width: `${(c.understood / (c.topics || 1)) * 100}%` }} />
                </span>
              </Link>
            ))}
          </div>
        </section>
      ))}
    </>
  )
}
