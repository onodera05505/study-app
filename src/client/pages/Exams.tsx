import { useCallback, useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { api } from '../lib/api'
import { exam } from '../exam'

type Exam = {
  exam: string
  examLabel: string
  questions: number
  attempts: number
  bestScore: number | null
}

type InProgress = { scopeLabel: string; questionCount: number; answered: number }

export function Exams() {
  const [exams, setExams] = useState<Exam[] | null>(null)
  const [error, setError] = useState('')
  const [loadError, setLoadError] = useState('')
  const [busy, setBusy] = useState(false)
  const [guideError, setGuideError] = useState('')
  const navigate = useNavigate()

  const load = useCallback(() => {
    setLoadError('')
    setExams(null)
    api<{ exams: Exam[] }>('/exams')
      .then((d) => setExams(d.exams))
      .catch((e) => setLoadError(e.message))
  }, [])

  useEffect(() => {
    load()
  }, [load])

  async function inProgressGuide() {
    const guide = '練習テスト画面から再開または破棄してください。'
    setGuideError('')
    try {
      const d = await api<{ session: InProgress | null }>('/sessions/current')
      setError(
        d.session
          ? `進行中のテストがあります（${d.session.scopeLabel}・${d.session.answered}／${d.session.questionCount} 問 回答済み）。${guide}`
          : `進行中のテストがあります。${guide}`,
      )
    } catch (e: any) {
      setError(`進行中のテストがあります。${guide}`)
      setGuideError(e.message)
    }
  }

  async function start(body: Record<string, unknown>) {
    if (!window.confirm(`${exam.mockMinutes}分のタイマーが始まります。受験を開始しますか？`)) return
    setBusy(true)
    setError('')
    setGuideError('')
    try {
      const s = await api<{ id: string }>('/sessions', { method: 'POST', body })
      navigate(`/sessions/${s.id}`)
    } catch (e: any) {
      if (e.status === 409) await inProgressGuide()
      else setError(e.message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <>
      <h1>{exam.words.mock}</h1>
      <p className="lead">
        {exam.roadmap
          ? `${exam.mockSize}問・${exam.mockMinutes}分 で通しで解きます。途中で中断しても、時間内なら再開できます。`
          : `本番と同じ ${exam.mockSize}問・${exam.mockMinutes}分 で通しで解きます。途中で中断しても、時間内なら再開できます。`}
      </p>

      <div className="notice">
        {exam.passRule}
      </div>
      {error && <p className="error">{error}</p>}
      {guideError && (
        <div className="notice">
          <p className="error" style={{ margin: 0 }}>
            {guideError}
          </p>
          <div className="btn-row" style={{ marginTop: '0.6rem' }}>
            <button className="btn" onClick={() => inProgressGuide()}>
              再読み込み
            </button>
          </div>
        </div>
      )}

      <h2>{exam.roadmap ? '1 日分（3 単位・6 問）を解く' : '公開回をそのまま解く'}</h2>
      <ul className="list">
        {(exams ?? []).map((e) => (
          <li key={e.exam} className="row">
            <span className="grow">
              <span className="term">{e.examLabel}</span>
              <span className="meta">
                {' '}
                {e.questions}問
                {e.attempts > 0 &&
                  ` ・ ${e.attempts}回受験 ・ 最高 ${e.bestScore ?? 0}/${e.questions}問`}
              </span>
            </span>
            <button
              className="btn btn-primary"
              disabled={busy}
              onClick={() => start({ kind: 'mock', exam: e.exam })}
            >
              受験する
            </button>
          </li>
        ))}
        {loadError && (
          <li>
            <p className="error">{loadError}</p>
            <button className="btn" onClick={load}>
              再読み込み
            </button>
          </li>
        )}
        {exams === null && !loadError && <li className="muted">読み込み中…</li>}
        {exams !== null && exams.length === 0 && (
          <li className="muted">{exam.roadmap ? '取り込み済みの日がありません。' : '取り込み済みの回がありません。'}</li>
        )}
      </ul>

      <h2>全範囲からランダム</h2>
      <div className="card">
        <p style={{ marginTop: 0 }}>
          {exam.roadmap ? '全 42 単位から 1 問ずつ、分野の単位数（' : '取り込み済みの全回から、本番の分野比率（'}
          {Object.entries(exam.fieldRatio)
            .map(([f, n]) => `${exam.roadmap ? f : f.replace('系', '')}${n}`)
            .join('・')}
          ）に寄せて{exam.mockSize}問を構成します。繰り返し受験できます。
        </p>
        <button className="btn btn-primary" disabled={busy} onClick={() => start({ kind: 'mock' })}>
          ランダム{exam.mockSize}問で受験する
        </button>
      </div>
    </>
  )
}
