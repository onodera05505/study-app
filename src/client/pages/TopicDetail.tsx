import { exam } from '../exam'
import { tierLabelOf } from '../../shared/exam'
import { useEffect, useState } from 'react'
import { annotateLastPage } from '../lib/lastPage'
import { withoutStorage } from '../lib/storage'
import { Link, useLocation, useNavigate, useNavigationType, useParams } from 'react-router-dom'
import { BackLink } from '../components/BackLink'
import { DupBadge } from '../components/DupBadge'
import { Explanation, type ExplanationData } from '../components/Explanation'
import { Figure } from '../components/Figure'
import { Markdown } from '../components/Markdown'
import { api, clearLastTopic, getLastTopic, setLastTopic, invalidateCached } from '../lib/api'
import type { FrequencyTier, StatusSource, StatusValue, TopicLink } from '../lib/api'
import { isFromResumeLink, type ResumeGoneState } from '../lib/resume'
import { formatChoice } from '../lib/choice'
import { TierBadge } from '../components/TierBadge'
import { FrequencyMark, StatusChoice, SYLLABUS_TOPIC, SyllabusTopicMark, TopicUnderstanding } from '../components/StatusBadge'

type Detail = {
  topic: {
    id: number
    term: string
    subtitle: string | null
    explanation: string | null
    detail: string | null
    questionCount: number
    frequencyTier: FrequencyTier | null
    status: StatusValue | null
    statusSource: StatusSource | null
    field: string
    major: string
    middle: string
    middleNo: number
    itemName: string
    tier: number | null
  }
  questions: {
    id: string
    number: number
    examLabel: string
    text: string
    choices: Record<string, string>
    answer: string
    hasFigure: number
    figureDescription: string | null
    figureImage: string | null
    citation: string
    modified: number
    timesAsked: number
    otherCitations: string[]
    explanation: ExplanationData | null
  }[]
  prerequisites: TopicLink[]
  siblings: TopicLink[]
  nextTopic: TopicLink | null
  neighbors: { prev: { id: number; term: string } | null; next: { id: number; term: string } | null } | null
}

function TopicLinkRow({ link }: { link: TopicLink }) {
  return (
    <Link to={`/topics/${link.id}`} className="row">
      <span className="freq">
        <b>{link.questionCount}</b>
        <small>回</small>
        <FrequencyMark tier={link.frequencyTier} />
      </span>
      <span className="grow term">{link.term}</span>
    </Link>
  )
}

export function TopicDetail() {
  const { id } = useParams()
  const navigate = useNavigate()
  const location = useLocation()
  const navigationType = useNavigationType()
  const fromResumeLink = navigationType !== 'POP' && isFromResumeLink(location.state)
  const [attempt, setAttempt] = useState(0)
  const [data, setData] = useState<Detail | null>(null)
  const [status, setStatus] = useState<number>(1)
  const [source, setSource] = useState<StatusSource | null>(null)
  const [openDetail, setOpenDetail] = useState(false)
  const [openQuestions, setOpenQuestions] = useState<Record<string, boolean>>({})
  const [openExpl, setOpenExpl] = useState<Record<string, boolean>>({})
  const [allQuestions, setAllQuestions] = useState(false)
  const [error, setError] = useState('')
  const [drillError, setDrillError] = useState('')
  const [markError, setMarkError] = useState('')

  useEffect(() => {
    setData(null)
    setOpenDetail(false)
    setAllQuestions(false)
    setError('')
    setDrillError('')
    setMarkError('')
    api<Detail>(`/topics/${id}`)
      .then((d) => {
        setData(d)
        setStatus(d.topic.status ?? 1)
        setSource(d.topic.statusSource ?? null)
        withoutStorage(() => annotateLastPage({ topicId: d.topic.id, label: `学習の単位「${d.topic.term}」` }), null)
        withoutStorage(
          () =>
            setLastTopic({
              id: d.topic.id,
              term: d.topic.term,
              middle: d.topic.middle,
              middleNo: d.topic.middleNo,
            }),
          null,
        )
      })
      .catch((e) => {
        if (fromResumeLink && e.status === 404) {
          const gone: ResumeGoneState = { resumeGone: { term: getLastTopic()?.term ?? null } }
          clearLastTopic()
          navigate('/topics', { replace: true, state: gone })
          return
        }
        setError(e.message)
      })
  }, [id, attempt, fromResumeLink, navigate])

  async function mark(next: number) {
    const prev = status
    const prevSource = source
    setStatus(next)
    if (prevSource !== null) setSource('override')
    setMarkError('')
    try {
      await api(`/topics/${id}/progress`, { method: 'PUT', body: { status: next } })
      invalidateCached()
    } catch (e: any) {
      setStatus(prev)
      setSource(prevSource)
      setMarkError(e.message)
    }
  }

  async function drill() {
    setDrillError('')
    try {
      const s = await api<{ id: string }>('/sessions', {
        method: 'POST',
        body: { kind: 'drill', topicId: Number(id) },
      })
      navigate(`/sessions/${s.id}`)
    } catch (e: any) {
      setDrillError(
        e.status === 409
          ? '進行中のテストがあります。練習テスト画面から再開または破棄してください。'
          : e.message,
      )
    }
  }

  if (error)
    return (
      <>
        <p className="error">{error}</p>
        <button className="btn" onClick={() => setAttempt((n) => n + 1)}>
          再読み込み
        </button>
      </>
    )
  if (!data) return <p className="muted">読み込み中…</p>
  const t = data.topic
  const FIRST_QUESTIONS = 5
  const shownQuestions = allQuestions ? data.questions : data.questions.slice(0, FIRST_QUESTIONS)
  const hiddenQuestions = data.questions.length - shownQuestions.length

  return (
    <>
      <BackLink to={exam.roadmap ? '/topics' : `/topics?middleNo=${t.middleNo}`} label={exam.roadmap ? 'ロードマップに戻る' : `${t.middle} に戻る`} />
      {!exam.roadmap && (
        <nav className="crumb" aria-label="階層の道筋">
          <Link to="/topics">単元の一覧</Link> / {t.field} /{' '}
          <Link to={`/topics?middleNo=${t.middleNo}`}>{t.middle}</Link> / <span aria-current="page">{t.term}</span>
        </nav>
      )}
      <h1 className={t.subtitle ? 'has-subtitle' : undefined}>{t.term}</h1>
      {t.subtitle && <p className="topic-subtitle">{t.subtitle}</p>}
      {exam.roadmap && tierLabelOf(exam.roadmapSpec, t.tier) && (
        <p className="rm-tier-topic">
          <TierBadge level={t.tier} label={tierLabelOf(exam.roadmapSpec, t.tier)!} />
        </p>
      )}
      {!exam.roadmap && t.questionCount === 0 && (
        <p className="lead">過去問ではまだ出題されていない範囲を学ぶ、{SYLLABUS_TOPIC}です。</p>
      )}
      {!exam.roadmap && t.questionCount > 0 && (
        <p className="lead">
          過去問で <b>{t.questionCount} 回</b> 出題されています。
          {t.frequencyTier && (
            <>
              {' '}
              <FrequencyMark tier={t.frequencyTier} />
            </>
          )}
        </p>
      )}
      {!exam.roadmap && source && <TopicUnderstanding status={status} source={source} />}

      {!exam.roadmap && data.prerequisites.length > 0 && (
        <section className="prereq">
          <h2>前提の論点</h2>
          <ul className="list">
            {data.prerequisites.map((p) => (
              <li key={p.id}>
                <TopicLinkRow link={p} />
              </li>
            ))}
          </ul>
        </section>
      )}

      {t.explanation ? (
        <div className="card">
          <Markdown source={t.explanation} />
          {t.detail && (
            <>
              <button
                className="btn"
                style={{ marginTop: '0.9rem' }}
                onClick={() => setOpenDetail((v) => !v)}
              >
                {openDetail ? '詳しい解説を閉じる' : '詳しく解説'}
              </button>
              {openDetail && <Markdown source={t.detail} className="md-detail" />}
            </>
          )}
        </div>
      ) : (
        <div className="notice">
          この論点の解説はまだ作成されていません。下の{exam.words.question}と解答で学習できます。
        </div>
      )}

      {!exam.roadmap && (
        <>
          <div className="btn-row" style={{ marginTop: '1rem' }}>
            <button className="btn" onClick={drill} disabled={t.questionCount === 0}>
              論点ドリルを始める（{t.questionCount}問）
            </button>
          </div>
          {drillError && <p className="error">{drillError}</p>}
        </>
      )}

      <h2>{exam.roadmap ? 'この単位の確認問題' : 'この論点が出題された過去問'}</h2>
      <ul className="list">
        {shownQuestions.map((q) => {
          const open = openQuestions[q.id]
          return (
            <li key={q.id} className="card">
              <DupBadge timesAsked={q.timesAsked} otherCitations={q.otherCitations} />
              <p className="question" style={{ marginTop: 0 }}>{q.text}</p>
              <Figure hasFigure={q.hasFigure} description={q.figureDescription} image={q.figureImage} />
              <div className="choices">
                {Object.entries(q.choices).map(([k, v]) => (
                  <div
                    key={k}
                    className={`choice choice-static ${open && k === q.answer ? 'correct' : ''}`}
                  >
                    <b>{k}</b>
                    <span>
                      {formatChoice(v).map((line, i) => (
                        <span key={i} className="choice-line">
                          {line}
                        </span>
                      ))}
                    </span>
                  </div>
                ))}
              </div>
              <div className="btn-row">
                <button
                  className="btn"
                  onClick={() => setOpenQuestions((s) => ({ ...s, [q.id]: !s[q.id] }))}
                >
                  {open ? '答えを隠す' : '答えを見る'}
                </button>
                {open && q.explanation && (
                  <button
                    className="btn"
                    onClick={() => setOpenExpl((s) => ({ ...s, [q.id]: !s[q.id] }))}
                  >
                    {openExpl[q.id] ? '問題解説を閉じる' : '問題解説'}
                  </button>
                )}
              </div>
              {open && openExpl[q.id] && (
                <Explanation data={q.explanation} answer={q.answer} />
              )}
              {!exam.roadmap && (
                <p className="citation">
                  {q.citation}
                  {!!q.modified && <span className="modified-note">（一部改変）</span>}
                </p>
              )}
            </li>
          )
        })}
        {data.questions.length === 0 && <li className="muted">{exam.roadmap ? '確認問題がありません。' : '紐づく過去問がありません。'}</li>}
      </ul>
      {hiddenQuestions > 0 && (
        <div className="btn-row" style={{ marginTop: '0.6rem' }}>
          <button className="btn" onClick={() => setAllQuestions(true)}>
            残り {hiddenQuestions} 問を表示
          </button>
        </div>
      )}

      {!exam.roadmap && data.siblings.length > 0 && (
        <>
          <h2>他の論点</h2>
          <p className="muted" style={{ fontSize: '0.82rem', marginTop: '-0.4rem' }}>
            単元 <Link to={`/topics?middleNo=${t.middleNo}`}>{t.middle}</Link> の全体はこちら。
          </p>
          <ul className="list">
            {data.siblings.map((s) => (
              <li key={s.id}>
                <TopicLinkRow link={s} />
              </li>
            ))}
          </ul>
        </>
      )}

      {!exam.roadmap && (
      <div className="next-move">
        {data.nextTopic ? (
          <Link to={`/topics/${data.nextTopic.id}`} className="next-move-link">
            <span className="next-move-label">次に学ぶ</span>
            <span className="next-move-term">{data.nextTopic.term}</span>
            {data.nextTopic.questionCount === 0 ? (
              <SyllabusTopicMark />
            ) : (
              <span className="freq">
                <b>{data.nextTopic.questionCount}</b>
                <small>回</small>
                <FrequencyMark tier={data.nextTopic.frequencyTier} />
              </span>
            )}
            <span className="next-move-arrow">→</span>
          </Link>
        ) : (
          <div className="next-move-done">
            論点はひととおり学べました。
            <Link to="/topics">単元の一覧へ</Link>
          </div>
        )}
      </div>
      )}

      {exam.roadmap && (
        <div className="btn-row rm-nav" style={{ margin: '1.2rem 0 0.4rem' }}>
          {data.neighbors?.prev ? (
            <Link className="btn" to={`/topics/${data.neighbors.prev.id}`}>← 前の単位（{data.neighbors.prev.term}）</Link>
          ) : (
            <button type="button" className="btn" disabled>← 前の単位（最初）</button>
          )}
          {data.neighbors?.next ? (
            <Link className="btn btn-primary" to={`/topics/${data.neighbors.next.id}`}>次の単位（{data.neighbors.next.term}）→</Link>
          ) : (
            <button type="button" className="btn" disabled>次の単位（最後）</button>
          )}
        </div>
      )}

      <div className="btn-row" style={{ margin: '0.8rem 0 1rem' }}>
        <Link className="btn" to={exam.roadmap ? '/topics' : `/topics?middleNo=${t.middleNo}`}>
          {exam.roadmap ? 'ロードマップに戻る' : `${t.middle} の一覧に戻る`}
        </Link>
        <Link className="btn" to="/">
          ホームへ
        </Link>
      </div>

      {markError && (
        <>
          <p className="error" style={{ marginBottom: 0 }}>
            {markError}
          </p>
          <p className="muted" style={{ margin: '0.2rem 0 0', fontSize: '0.85rem' }}>
            理解度は保存できていません。もう一度押してください。
          </p>
        </>
      )}
      <div className="dock">
        <span className="lab">理解度</span>
        <StatusChoice status={status} onChoose={mark} />
      </div>
    </>
  )
}
