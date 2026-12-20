import { useState } from 'react'
import { PmCaseReview, PmItems, type PmScoreDraft } from './PmItems'
import {
  PM_SCORE_MARK,
  formatPmTime,
  leavesOf,
  recordPmSelfScores,
  revealPmAnswers,
  savePmAnswers,
  type PmAnswer,
  type PmAttempt,
  type PmCase,
  type PmScore,
} from '../lib/pmApi'
import { answersToShow, getPmDraft, setPmDraft } from '../lib/pmDraft'
import { withoutStorage } from '../lib/storage'

const nowSec = () => Math.floor(Date.now() / 1000)

function recordOf(answers: PmAnswer[]): Record<string, string> {
  return Object.fromEntries(answers.map((a) => [a.itemId, a.text]))
}

function initialAnswers(attempt: PmAttempt): Record<string, string> {
  if (attempt.status !== 'answering') return recordOf(attempt.answers)
  const draft = withoutStorage(() => getPmDraft(attempt.id), null)
  return recordOf(answersToShow(attempt, draft))
}

function initialScores(attempt: PmAttempt): Record<string, PmScoreDraft> {
  return Object.fromEntries(
    (attempt.scores ?? []).map((s) => [s.itemId, { selfScore: s.selfScore, points: s.pointsChecked }]),
  )
}

export function PmTallyLine({ tally }: { tally: { good: number; partial: number; bad: number } }) {
  return (
    <p className="pm-tally">
      {PM_SCORE_MARK[2]} <b>{tally.good}</b> · {PM_SCORE_MARK[1]} <b>{tally.partial}</b> · {PM_SCORE_MARK[0]}{' '}
      <b>{tally.bad}</b>
    </p>
  )
}

export function PmWorkspace({
  kase,
  attempt,
  onAttempt,
}: {
  kase: PmCase
  attempt: PmAttempt
  onAttempt: (a: PmAttempt) => void
}) {
  const leaves = leavesOf(kase.items)
  const [answers, setAnswers] = useState<Record<string, string>>(() => initialAnswers(attempt))
  const [scores, setScores] = useState<Record<string, PmScoreDraft>>(() => initialScores(attempt))
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [savedNote, setSavedNote] = useState('')

  const answering = attempt.status === 'answering'
  const payload = (): PmAnswer[] => leaves.map((l) => ({ itemId: l.id, text: answers[l.id] ?? '' }))

  function onAnswer(itemId: string, text: string) {
    const next = { ...answers, [itemId]: text }
    setAnswers(next)
    setSavedNote('')
    withoutStorage(
      () =>
        setPmDraft({
          attemptId: attempt.id,
          answers: leaves.map((l) => ({ itemId: l.id, text: next[l.id] ?? '' })),
          savedAt: nowSec(),
        }),
      null,
    )
  }

  function onScore(itemId: string, score: PmScoreDraft) {
    setScores((cur) => ({ ...cur, [itemId]: score }))
    setSavedNote('')
  }

  function run(send: () => Promise<PmAttempt>, after: (a: PmAttempt) => void) {
    if (busy) return
    setBusy(true)
    setError('')
    send()
      .then((a) => {
        after(a)
        onAttempt(a)
      })
      .catch((e) => setError(e.message))
      .finally(() => setBusy(false))
  }

  function save() {
    run(
      () => savePmAnswers(attempt.id, payload()),
      (a) => setSavedNote(`取り組みに保存しました（${formatPmTime(a.savedAt ?? nowSec())}）`),
    )
  }

  function reveal() {
    run(
      () => revealPmAnswers(attempt.id, payload()),
      () => {
        setSavedNote('')
        withoutStorage(() => setPmDraft({ attemptId: attempt.id, answers: [], savedAt: nowSec() }), null)
      },
    )
  }

  const scorePayload: PmScore[] | null = leaves.every((l) => scores[l.id]?.selfScore != null)
    ? leaves.map((l) => ({
        itemId: l.id,
        selfScore: scores[l.id].selfScore!,
        pointsChecked: scores[l.id].points,
      }))
    : null

  function record() {
    if (!scorePayload) return
    run(
      () => recordPmSelfScores(attempt.id, scorePayload),
      (a) => setSavedNote(`自己採点を記録しました（${formatPmTime(a.scoredAt ?? nowSec())}）`),
    )
  }

  return (
    <>
      <PmItems
        items={kase.items}
        answers={answers}
        citation={kase.citation}
        showAnswers
        onAnswer={answering ? onAnswer : undefined}
        reveal={attempt.reveal}
        scores={answering ? undefined : scores}
        onScore={answering ? undefined : onScore}
      />

      {attempt.reveal && <PmCaseReview review={attempt.reveal.caseReview} />}

      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      {savedNote && (
        <p className="muted" role="status">
          {savedNote}
        </p>
      )}

      {answering ? (
        <div className="pm-actions">
          <div className="btn-row">
            <button type="button" className="btn" disabled={busy} onClick={save} data-testid="savePmAnswers">
              取り組みに保存する
            </button>
            <button
              type="button"
              className="btn btn-primary"
              disabled={busy}
              onClick={reveal}
              data-testid="revealPmAnswers"
            >
              答えを出す
            </button>
          </div>
          <p className="muted pm-note">答えを出すと、この取り組みの午後の答えは変えられません。</p>
        </div>
      ) : (
        <div className="pm-actions">
          {attempt.tally && <PmTallyLine tally={attempt.tally} />}
          <div className="btn-row">
            <button
              type="button"
              className="btn btn-primary"
              disabled={busy || !scorePayload}
              onClick={record}
              data-testid="recordPmSelfScores"
            >
              {attempt.status === 'scored' ? '自己採点を記録し直す' : '自己採点を終える'}
            </button>
          </div>
          {!scorePayload && <p className="muted pm-note">設問ごとに ○・△・× のどれかを選ぶと記録できます。</p>}
        </div>
      )}
    </>
  )
}
