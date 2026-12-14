import { exam } from '../exam'
import { useCallback, useEffect, useRef, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { DupBadge } from '../components/DupBadge'
import { Explanation, type ExplanationData } from '../components/Explanation'
import { Figure } from '../components/Figure'
import { api, invalidateCached } from '../lib/api'
import { formatChoice } from '../lib/choice'
import { annotateLastPage } from '../lib/lastPage'
import { withoutStorage } from '../lib/storage'

type Current = {
  session: {
    id: string
    kind: string
    scopeLabel: string
    questionCount: number
    sourceExam: string | null
  }
  question: {
    idx: number
    text: string
    choices: Record<string, string>
    citation: string
    modified: boolean
    hasFigure: boolean
    figureDescription: string | null
    figureImage: string | null
    timesAsked: number
    otherCitations: string[]
  } | null
  answered: number
  remainingSec: number | null
  finished: boolean
  expired?: boolean
}

function formatTime(sec: number): string {
  const m = Math.floor(sec / 60)
  return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}:${String(
    Math.floor(sec % 60),
  ).padStart(2, '0')}`
}

export function Session() {
  const { id } = useParams()
  const navigate = useNavigate()
  const [data, setData] = useState<Current | null>(null)
  const [picked, setPicked] = useState<string | null>(null)
  const [judged, setJudged] = useState<{
    correct: boolean
    correctAnswer: string
    explanation: ExplanationData | null
  } | null>(null)
  const [error, setError] = useState('')
  const [loadError, setLoadError] = useState('')
  const [notFound, setNotFound] = useState(false)
  const [sending, setSending] = useState(false)
  const [remaining, setRemaining] = useState<number | null>(null)
  const [finishError, setFinishError] = useState('')
  const finishReplace = useRef(true)

  const finish = useCallback(
    async (replace: boolean) => {
      finishReplace.current = replace
      setFinishError('')
      try {
        await api(`/sessions/${id}/finish`, { method: 'POST' })
        invalidateCached()
        navigate(`/sessions/${id}/result`, { replace })
      } catch (e: any) {
        setFinishError(e.message)
      }
    },
    [id, navigate],
  )

  const load = useCallback(async (): Promise<Current | null> => {
    try {
      const d = await api<Current>(`/sessions/${id}/current`)
      setData(d)
      if (d.question) withoutStorage(() => annotateLastPage({ questionId: `${d.session.id}#${d.question!.idx}`, label: `${d.session.scopeLabel} の ${d.question!.idx + 1} 問目` }), null)
      setRemaining(d.remainingSec)
      setPicked(null)
      setJudged(null)
      setSending(false)
      setLoadError('')
      setNotFound(false)
      if (d.finished) await finish(true)
      return d
    } catch (e: any) {
      setLoadError(e.message)
      setNotFound(e.status === 404)
      return null
    }
  }, [id, finish])

  useEffect(() => {
    load()
  }, [load])

  useEffect(() => {
    if (remaining === null) return
    if (remaining <= 0) {
      finish(true)
      return
    }
    const t = setTimeout(() => setRemaining((r) => (r === null ? null : r - 1)), 1000)
    return () => clearTimeout(t)
  }, [remaining, finish])

  const isMock = data?.session.kind === 'mock'

  async function answer(choice: string) {
    if (!data?.question || judged || sending) return
    const idx = data.question.idx
    setPicked(choice)
    setSending(true)
    try {
      const res = await api<
        | { correct: boolean; correctAnswer: string; explanation: ExplanationData | null; remaining: number; finished: boolean }
        | { remaining: number; finished: boolean }
      >(`/sessions/${id}/answer`, {
        method: 'POST',
        body: { idx, answer: choice },
      })
      if (!isMock && 'correct' in res) invalidateCached()
      if (isMock || !('correct' in res)) {
        await load()
        return
      }
      setJudged({
        correct: res.correct,
        correctAnswer: res.correctAnswer,
        explanation: res.explanation ?? null,
      })
    } catch (e: any) {
      if (e.status === 409) {
        const d = await load()
        if (d && !d.finished && d.question && d.question.idx !== idx)
          setError('問題の表示がずれていたため読み込み直しました。')
      } else {
        setError(e.message)
        setPicked(null)
      }
    } finally {
      setSending(false)
    }
  }

  const heading = <h1 className="sr-only">出題中</h1>

  if (loadError)
    return (
      <div className="card">
        {heading}
        <p className="error" role="alert" style={{ marginTop: 0 }}>
          {loadError}
        </p>
        <p className="muted" style={{ margin: '0.2rem 0 0.6rem', fontSize: '0.85rem' }}>
          {notFound ? 'このテストでは続けられません。' : '現在の問題を取れていません。'}
        </p>
        <div className="btn-row">
          <button type="button" className="btn" onClick={() => load()}>
            再読み込み
          </button>
          {notFound && (
            <button type="button" className="btn btn-primary" onClick={() => navigate('/practice')}>
              練習テストへ戻る
            </button>
          )}
        </div>
      </div>
    )
  if (!data)
    return (
      <>
        {heading}
        <p className="muted">読み込み中…</p>
      </>
    )
  if (!data.question)
    return (
      <div className="card">
        {heading}
        <p className="muted" style={{ marginTop: 0 }}>
          集計中…
        </p>
        {finishError && (
          <>
            <p className="error" style={{ marginBottom: 0 }}>
              {finishError}
            </p>
            <p className="muted" style={{ margin: '0.2rem 0 0.6rem', fontSize: '0.85rem' }}>
              まだ採点できていません。
            </p>
            <button className="btn btn-primary" onClick={() => finish(finishReplace.current)}>
              もう一度採点する
            </button>
          </>
        )}
      </div>
    )

  const q = data.question
  const done = data.answered + (judged ? 1 : 0)
  const total = data.session.questionCount

  return (
    <>
      {heading}
      <div className="exam-top">
        <span className="idx">
          {done} / {total}
        </span>
        <span className="prog">
          <i style={{ width: `${(done / total) * 100}%` }} />
        </span>
        {remaining !== null && (
          <span className={`timer ${remaining < 300 ? 'low' : ''}`}>{formatTime(remaining)}</span>
        )}
      </div>
      <p className="muted" style={{ margin: '0 0 0.6rem', fontSize: '0.8rem' }}>
        {data.session.scopeLabel}
      </p>

      <div className="card">
        {!data.session.sourceExam && (
          <DupBadge timesAsked={q.timesAsked} otherCitations={q.otherCitations} />
        )}
        <p className="question" style={{ marginTop: 0 }}>{q.text}</p>
        <Figure hasFigure={q.hasFigure} description={q.figureDescription} image={q.figureImage} />

        <div className="choices">
          {Object.entries(q.choices).map(([k, v]) => {
            let cls = ''
            if (judged) {
              if (k === judged.correctAnswer) cls = 'correct'
              else if (k === picked) cls = 'wrong'
            }
            return (
              <button
                key={k}
                className={`choice ${cls}`}
                disabled={!!judged || sending}
                onClick={() => answer(k)}
              >
                <b>{k}</b>
                <span>
                  {formatChoice(v).map((line, i) => (
                    <span key={i} className="choice-line">
                      {line}
                    </span>
                  ))}
                </span>
              </button>
            )
          })}
        </div>

        {judged && (
          <>
            <p className={`verdict ${judged.correct ? 'ok' : 'ng'}`}>
              {judged.correct ? '正解' : `不正解 — 正解は ${judged.correctAnswer}`}
            </p>
            <Explanation data={judged.explanation} answer={judged.correctAnswer} />
            <button className="btn btn-primary" onClick={load}>
              次の問題へ
            </button>
          </>
        )}
        {error && <p className="error">{error}</p>}
        {finishError && (
          <>
            <p className="error" style={{ marginBottom: 0 }}>
              {finishError}
            </p>
            <p className="muted" style={{ margin: '0.2rem 0 0.6rem', fontSize: '0.85rem' }}>
              まだ採点できていません。
            </p>
            <button className="btn" onClick={() => finish(finishReplace.current)}>
              もう一度採点する
            </button>
          </>
        )}
        {!exam.roadmap && (
          <p className="citation">
            {q.citation}
            {q.modified && <span className="modified-note">（一部改変）</span>}
          </p>
        )}
      </div>

      <div className="btn-row" style={{ marginTop: '1rem' }}>
        <button className="btn" onClick={() => navigate('/')}>
          中断してホームへ
        </button>
        <button
          className="btn"
          onClick={() => {
            const rest = total - done
            if (!window.confirm(`残り ${rest} 問は未回答のまま採点します。よろしいですか？`)) return
            finish(false)
          }}
        >
          ここまでで採点する
        </button>
      </div>
    </>
  )
}
