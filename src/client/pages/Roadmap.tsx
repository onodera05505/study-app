import { useCallback, useEffect, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { api, getLastTopic } from '../lib/api'
import type { LastTopic } from '../lib/api'
import { discardCurrentSession } from '../lib/discardCurrent'
import { exam } from '../exam'
import { roundCountOf, roundHeadingOf, tierLabelOf } from '../../shared/exam'
import { StatusBadge, statusRowClass } from '../components/StatusBadge'
import { TierMark, TierStars } from '../components/TierBadge'

type DayExam = { exam: string; examLabel: string; questions: number; attempts: number; bestScore: number | null }

type InProgress = { id: string; scopeLabel: string; questionCount: number; answered: number }

type InProgressNotice =
  | { exam: string; kind: 'fetched'; session: InProgress }
  | { exam: string; kind: 'fetchFailed'; message: string }
  | { exam: string; kind: 'gone' }

type Unit = {
  id: number
  term: string
  subtitle: string | null
  questionCount: number
  status: number | null
  field: string
  middle: string
  itemName: string
  sortOrder: number | null
  round: string | null
  roundLabel: string | null
  tier: number | null
}

const spec = exam.roadmapSpec
const TIERS = spec?.tiers ?? []
const ALL_TIERS = TIERS.map((t) => t.level)

export function Roadmap() {
  const [units, setUnits] = useState<Unit[] | null>(null)
  const [error, setError] = useState('')
  const [exams, setExams] = useState<DayExam[] | null>(null)
  const [visits, setVisits] = useState<{ streak: number } | null>(null)
  const [last, setLast] = useState<LastTopic | null>(null)
  const [startError, setStartError] = useState<{ exam: string; message: string } | null>(null)
  const [inProgress, setInProgress] = useState<InProgressNotice | null>(null)
  const [discardError, setDiscardError] = useState('')
  const [busy, setBusy] = useState(false)
  const [tierSel, setTierSel] = useState<number[]>(ALL_TIERS)
  const [howOpen, setHowOpen] = useState(false)
  const navigate = useNavigate()

  const load = useCallback(() => {
    setTierSel(ALL_TIERS)
    setHowOpen(false)
    setError('')
    setStartError(null)
    setInProgress(null)
    setDiscardError('')
    setUnits(null)
    api<{ topics: Unit[] }>('/topics?limit=500')
      .then((d) => setUnits(d.topics))
      .catch((e) => setError(e.message))
    api<{ exams: DayExam[] }>('/exams').then((d) => setExams(d.exams)).catch(() => setExams([]))
    api<{ visits: { streak: number } }>('/me').then((d) => setVisits(d.visits)).catch(() => setVisits(null))
  }, [])

  useEffect(() => {
    load()
    setLast(getLastTopic())
  }, [load])

  const fetchInProgress = useCallback(async (examId: string) => {
    setBusy(true)
    setDiscardError('')
    setInProgress(null)
    try {
      const d = await api<{ session: InProgress | null }>('/sessions/current')
      setInProgress(
        d.session
          ? {
              exam: examId,
              kind: 'fetched',
              session: {
                id: d.session.id,
                scopeLabel: d.session.scopeLabel,
                questionCount: d.session.questionCount,
                answered: d.session.answered,
              },
            }
          : { exam: examId, kind: 'gone' },
      )
    } catch (e: any) {
      setInProgress({ exam: examId, kind: 'fetchFailed', message: e.message })
    } finally {
      setBusy(false)
    }
  }, [])

  async function startDay(e: DayExam, heading: string) {
    if (busy) return
    setStartError(null)
    setInProgress(null)
    setDiscardError('')
    if (!window.confirm(`${spec?.roundCheck ?? ''}（${heading}・${e.questions} 問）を始めます。よろしいですか？`)) return
    setBusy(true)
    try {
      const s = await api<{ id: string }>('/sessions', { method: 'POST', body: { kind: 'mock', exam: e.exam } })
      navigate(`/sessions/${s.id}`)
    } catch (err: any) {
      if (err.status === 409) await fetchInProgress(e.exam)
      else setStartError({ exam: e.exam, message: err.message })
    } finally {
      setBusy(false)
    }
  }

  async function discardInProgress() {
    if (inProgress?.kind !== 'fetched') return
    setBusy(true)
    setDiscardError('')
    const r = await discardCurrentSession(inProgress.session.answered)
    if (r === 'discarded') setInProgress(null)
    else if (typeof r === 'object') setDiscardError(r.error)
    setBusy(false)
  }

  function toggleTier(level: number) {
    setTierSel((cur) => {
      if (!cur.includes(level)) return ALL_TIERS.filter((l) => l === level || cur.includes(l))
      return cur.length <= 1 ? cur : cur.filter((l) => l !== level)
    })
  }

  if (error)
    return (
      <>
        <h1>ロードマップ</h1>
        <p className="error">{error}</p>
        <button className="btn" onClick={load}>
          再読み込み
        </button>
      </>
    )

  const all = (units ?? []).slice().sort((a, b) => (a.sortOrder ?? 1e9) - (b.sortOrder ?? 1e9) || a.term.localeCompare(b.term, 'ja'))
  const isExtra = (u: Unit) => u.round != null && u.round === spec?.extraRoundId
  const main = all.filter((u) => !isExtra(u))
  const extras = all.filter(isExtra)
  const byRound = new Map<string | null, Unit[]>()
  if (main.some((u) => u.round == null)) byRound.set(null, [])
  for (const u of main) byRound.set(u.round, [...(byRound.get(u.round) ?? []), u])
  const rounds = [...byRound.keys()]
  const ordered = rounds.filter((r): r is string => r != null)
  const inOrder = main.filter((u) => u.round != null)
  const understood = inOrder.filter((u) => u.status === 3).length
  const filtering = TIERS.length > 0 && tierSel.length < ALL_TIERS.length
  const visible = (u: Unit) => !filtering || (u.tier != null && tierSel.includes(u.tier))
  const here = main.filter(visible).find((u) => (u.status ?? 1) < 3)
  const visibleExtras = extras.filter(visible)
  const first = all[0]
  const lastUnit = last ? all.find((u) => u.id === last.id) : undefined
  const head: { kind: 'last' | 'here' | 'first'; id: number; term: string; subtitle: string | null } | null =
    units === null
      ? last
        ? { kind: 'last', id: last.id, term: last.term, subtitle: null }
        : null
      : lastUnit
        ? { kind: 'last', id: lastUnit.id, term: lastUnit.term, subtitle: lastUnit.subtitle ?? null }
        : here
          ? { kind: 'here', id: here.id, term: here.term, subtitle: here.subtitle ?? null }
          : first
            ? { kind: 'first', id: first.id, term: first.term, subtitle: first.subtitle ?? null }
            : null
  const headLabel = { last: '前回の続きから', here: 'ここから', first: '最初の単位から始める' }

  const unitRow = (u: Unit, order: string, isHere: boolean) => {
    const st = u.status ?? 1
    const tier = tierLabelOf(spec, u.tier)
    return (
      <li key={u.id}>
        <Link to={`/topics/${u.id}`} className={statusRowClass(st, isHere ? 'rm-unit rm-here' : 'rm-unit')}>
          <span className="rm-order">{order}</span>
          <span className="grow">
            <span className="term">{u.term}</span>
            {u.subtitle && <span className="rm-subtitle">{u.subtitle}</span>}
            {(tier || isHere) && (
              <span className="rm-sub">
                {tier && <TierMark level={u.tier} label={tier} />}
                {isHere && <span className="rm-here-label">ここから</span>}
              </span>
            )}
          </span>
          <StatusBadge status={st} />
        </Link>
      </li>
    )
  }

  return (
    <>
      <h1 className="sr-only">ロードマップ</h1>
      {head && (
        <Link to={`/topics/${head.id}`} className="btn btn-primary btn-block go-study rm-go">
          <span className="rm-go-kicker">{headLabel[head.kind]}</span>
          <span className="rm-go-term">{head.term}</span>
          {head.subtitle && <span className="rm-go-sub">{head.subtitle}</span>}
        </Link>
      )}
      <p className="lead rm-stats">
        {visits && (
          <span className="rm-chip">
            連続 <b>{visits.streak}</b> 日
          </span>
        )}
        {units && (
          <span className="rm-chip">
            理解 <b>{understood}</b> / {inOrder.length} 単位
          </span>
        )}
        <span className="rm-chip">{roundCountOf(spec, ordered.length)}</span>
      </p>
      <div className="rm-howto">
        <button
          type="button"
          className="rm-howto-toggle"
          aria-expanded={howOpen}
          aria-controls="rm-howto-body"
          onClick={() => setHowOpen((v) => !v)}
        >
          学び方の説明
        </button>
        {howOpen && (
          <p id="rm-howto-body" className="rm-howto-body">
            上から順番どおりに読み、読み終えたら理解度を付けます。並びの最後にある「{spec?.roundCheck}」で、その範囲の確認問題をまとめて受けられます。
          </p>
        )}
      </div>

      {TIERS.length > 0 && units !== null && (
        <fieldset className="rm-tier-filter">
          <legend className="sr-only">印で絞り込む</legend>
          {TIERS.map((t) => {
            const on = tierSel.includes(t.level)
            return (
              <label key={t.level} className={`rm-tier-toggle t-${t.level}${on ? ' on' : ''}`} title={t.label}>
                <input
                  type="checkbox"
                  checked={on}
                  disabled={on && tierSel.length === 1}
                  onChange={() => toggleTier(t.level)}
                />
                <span className="rm-tier-check" aria-hidden="true" />
                <TierStars label={t.label} />
              </label>
            )
          })}
        </fieldset>
      )}

      {units === null && <p className="muted">読み込み中…</p>}
      {units !== null && main.length === 0 && <p className="muted">単位がありません。</p>}

      {rounds.map((r) => {
        const list = byRound.get(r)!
        const shown = list.filter(visible)
        const done = list.every((u) => u.status === 3)
        const doneCount = list.filter((u) => u.status === 3).length
        const heading = r == null ? '順序なし' : roundHeadingOf(spec, ordered.indexOf(r) + 1, list[0].roundLabel)
        const ex = r == null ? undefined : (exams ?? []).find((e) => e.exam === r)
        return (
          <section key={r ?? ''} className="rm-day">
            <div className="rm-day-top">
              <h2 className={done ? 'rm-day-head done' : 'rm-day-head'}>
                {heading}
                {done && <small>完了</small>}
              </h2>
              <span className="rm-prog" title={`理解 ${doneCount} / ${list.length}`}>
                <span className="sr-only">理解 </span>
                <span className="rm-prog-num">
                  {doneCount}/{list.length}
                </span>
                <span className="rm-prog-bar" aria-hidden="true">
                  <i style={{ width: `${list.length ? (doneCount / list.length) * 100 : 0}%` }} />
                </span>
              </span>
            </div>
            {shown.length > 0 && (
              <ul className="list">{shown.map((u) => unitRow(u, String(u.sortOrder ?? '-'), here?.id === u.id))}</ul>
            )}
            {ex && (
              <>
                <div className="rm-day-exam">
                  <button type="button" className="btn rm-day-exam-btn" disabled={busy} onClick={() => startDay(ex, heading)}>
                    {spec?.roundCheck}（{ex.questions} 問）
                  </button>
                  {ex.attempts > 0 && (
                    <span className="rm-day-score">
                      受けた {ex.attempts} 回 · 最高 <b>{ex.bestScore ?? 0}</b> / {ex.questions}
                    </span>
                  )}
                </div>
                {startError?.exam === ex.exam && (
                  <p className="error" role="alert">
                    {startError.message}
                  </p>
                )}
                {inProgress && inProgress.exam === ex.exam && (
                  <div className="notice" role="alert">
                    {inProgress.kind === 'fetched' && (
                      <>
                        <p style={{ margin: 0 }}>
                          進行中のテストがあります（{inProgress.session.scopeLabel} / 回答済み{' '}
                          {inProgress.session.answered} / 全体 {inProgress.session.questionCount} 問）。
                          {spec?.roundCheck}は、再開か破棄のあとに始められます。
                        </p>
                        <div className="btn-row" style={{ marginTop: '0.6rem' }}>
                          <button
                            type="button"
                            className="btn btn-primary"
                            onClick={() => navigate(`/sessions/${inProgress.session.id}`)}
                          >
                            再開する
                          </button>
                          <button type="button" className="btn" disabled={busy} onClick={discardInProgress}>
                            破棄する
                          </button>
                        </div>
                        {discardError && (
                          <p className="error" style={{ margin: '0.6rem 0 0' }}>
                            {discardError}
                          </p>
                        )}
                      </>
                    )}
                    {inProgress.kind === 'fetchFailed' && (
                      <>
                        <p className="error" style={{ margin: 0 }}>
                          {inProgress.message}
                        </p>
                        <p className="muted" style={{ margin: '0.2rem 0 0', fontSize: '0.85rem' }}>
                          進行中のテストがあるため、{spec?.roundCheck}は始められません。進行中のテストの範囲と回答の進み具合が取れていません。
                        </p>
                        <div className="btn-row" style={{ marginTop: '0.6rem' }}>
                          <button type="button" className="btn" disabled={busy} onClick={() => fetchInProgress(ex.exam)}>
                            再読み込み
                          </button>
                        </div>
                      </>
                    )}
                    {inProgress.kind === 'gone' && (
                      <p style={{ margin: 0 }}>
                        進行中のテストは、確かめているあいだに締められたか破棄されました。もう一度{spec?.roundCheck}を始めてください。
                      </p>
                    )}
                  </div>
                )}
              </>
            )}
          </section>
        )
      })}

      {visibleExtras.length > 0 && (
        <section className="rm-day">
          <h2 className="rm-day-head">{spec?.extraField}</h2>
          <p className="rm-extra-note">ロードマップには入れなかったが、読んでおくと役に立つ単位。順番は気にしなくてよい。</p>
          <ul className="list">{visibleExtras.map((u) => unitRow(u, '＋', false))}</ul>
        </section>
      )}
    </>
  )
}
