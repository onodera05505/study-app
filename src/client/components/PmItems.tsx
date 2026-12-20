import { Link } from 'react-router-dom'
import {
  PM_ANSWER_MAX_LENGTH,
  PM_SCORE_MARK,
  countChars,
  type PmAnswerForm,
  type PmItem,
  type PmReveal,
  type PmRevealItem,
  type PmSelfScore,
} from '../lib/pmApi'

export type PmScoreDraft = { selfScore: PmSelfScore | null; points: string[] }

type Props = {
  items: PmItem[]
  answers: Record<string, string>
  citation: string
  showAnswers: boolean
  onAnswer?: (itemId: string, text: string) => void
  reveal?: PmReveal | null
  scores?: Record<string, PmScoreDraft>
  onScore?: (itemId: string, score: PmScoreDraft) => void
}

const STAGES: PmSelfScore[] = [2, 1, 0]

const FORM_LABEL: Record<PmAnswerForm, string> = { choice: '選択', blank: '空欄', text: '記述', number: '数' }

function pathOf(item: PmItem, byId: Map<string, PmItem>): string {
  const labels: string[] = []
  let cur: PmItem | undefined = item
  while (cur) {
    labels.unshift(cur.label)
    cur = cur.parentId ? byId.get(cur.parentId) : undefined
  }
  return labels.join(' ')
}

function AnswerInput({
  item,
  name,
  value,
  onChange,
}: {
  item: PmItem
  name: string
  value: string
  onChange: (text: string) => void
}) {
  const label = `${name}の午後の答え`
  if (item.answerForm === 'choice' && item.choices) {
    return (
      <div className="pm-choices" role="radiogroup" aria-label={label} data-testid="savePmAnswers.answers">
        {Object.entries(item.choices).map(([mark, text]) => (
          <label key={mark} className="pm-choice">
            <input
              type="radio"
              name={`pm-answer-${item.id}`}
              value={mark}
              checked={value === mark}
              onChange={() => onChange(mark)}
            />
            <b>{mark}</b> {text}
          </label>
        ))}
      </div>
    )
  }
  if (item.answerForm === 'text') {
    return (
      <textarea
        className="pm-answer pm-answer-text"
        aria-label={label}
        value={value}
        maxLength={PM_ANSWER_MAX_LENGTH}
        rows={3}
        onChange={(e) => onChange(e.target.value)}
        data-testid="savePmAnswers.answers"
      />
    )
  }
  return (
    <input
      className="pm-answer"
      type="text"
      inputMode={item.answerForm === 'number' ? 'decimal' : undefined}
      aria-label={label}
      value={value}
      maxLength={PM_ANSWER_MAX_LENGTH}
      onChange={(e) => onChange(e.target.value)}
      data-testid="savePmAnswers.answers"
    />
  )
}

function CharCount({ text, limit }: { text: string; limit: number }) {
  const n = countChars(text)
  const over = n - limit
  return (
    <p className={`pm-count ${over > 0 ? 'over' : ''}`} aria-live="polite">
      {n} / {limit} 字
      {over > 0 && <span>（字数の指定を {over} 字超えています）</span>}
    </p>
  )
}

function RevealOf({ data, citation, name }: { data: PmRevealItem; citation: string; name: string }) {
  const e = data.explanation
  return (
    <div className="pm-reveal">
      <div className="pm-ipa" aria-label={`${name}の解答例`}>
        <h4>解答例（公開元が公表した物）</h4>
        <p>{data.answerExample.text}</p>
        {data.answerExample.alternatives.length > 0 && (
          <ul className="pm-alts">
            {data.answerExample.alternatives.map((a, i) => (
              <li key={i}>別解：{a}</li>
            ))}
          </ul>
        )}
        {data.answerExample.note && <p className="pm-answer-note">備考：{data.answerExample.note}</p>}
        <p className="citation">出典：{citation}</p>
      </div>
      <div className="pm-own" aria-label={`${name}の午後の解説`}>
        <h4>午後の解説（このアプリが書いた物。公開元が公表した物ではありません）</h4>
        {e ? (
          <>
            {e.whereToRead.length > 0 && (
              <p>
                読む所：
                {e.whereToRead.map((w) => ('heading' in w ? `〔${w.heading}〕` : w.figure)).join('・')}
              </p>
            )}
            <p>{e.reasoning}</p>
            {e.pitfalls.length > 0 && (
              <ul className="pm-pitfalls">
                {e.pitfalls.map((p, i) => (
                  <li key={i}>{p}</li>
                ))}
              </ul>
            )}
            {e.topics.length > 0 && (
              <p className="pm-topics">
                結び付く論点：
                {e.topics.map((t) => (
                  <Link key={t.id} to={`/topics/${t.id}`}>
                    {t.term}
                  </Link>
                ))}
              </p>
            )}
          </>
        ) : (
          <p className="muted">この設問の午後の解説はまだありません。</p>
        )}
      </div>
    </div>
  )
}

function ScoreControls({
  data,
  name,
  score,
  onScore,
}: {
  data: PmRevealItem
  name: string
  score: PmScoreDraft
  onScore: (score: PmScoreDraft) => void
}) {
  return (
    <div className="pm-score">
      <div className="pm-own">
        <h4>採点の観点（このアプリが書いた物。公開元が公表した物ではありません）</h4>
        {data.points.length > 0 ? (
          data.points.map((p) => (
            <label key={p.id} className="pm-point">
              <input
                type="checkbox"
                checked={score.points.includes(p.id)}
                onChange={(e) =>
                  onScore({
                    ...score,
                    points: e.target.checked ? [...score.points, p.id] : score.points.filter((x) => x !== p.id),
                  })
                }
                data-testid="recordPmSelfScores.scores.pointsChecked"
              />
              {p.text}
            </label>
          ))
        ) : (
          <p className="muted">この設問の採点の観点はまだありません。</p>
        )}
      </div>
      <div className="pm-stages" role="radiogroup" aria-label={`${name}の自己採点`}>
        {STAGES.map((s) => (
          <label key={s} className={`pm-stage ${score.selfScore === s ? 'on' : ''}`}>
            <input
              type="radio"
              name={`pm-stage-${data.itemId}`}
              checked={score.selfScore === s}
              onChange={() => onScore({ ...score, selfScore: s })}
              data-testid="recordPmSelfScores.scores.selfScore"
            />
            {PM_SCORE_MARK[s]}
          </label>
        ))}
      </div>
    </div>
  )
}

export function PmItems({ items, answers, citation, showAnswers, onAnswer, reveal, scores, onScore }: Props) {
  const byId = new Map(items.map((i) => [i.id, i]))
  const revealOf = new Map((reveal?.items ?? []).map((r) => [r.itemId, r]))
  return (
    <ol className="pm-items">
      {items.map((item) => {
        const name = pathOf(item, byId)
        const value = answers[item.id] ?? ''
        const revealed = revealOf.get(item.id)
        return (
          <li key={item.id} className={`pm-item level-${item.level}`}>
            <p className="pm-item-head">
              <b>{item.label}</b>
              {item.prompt && <span> {item.prompt}</span>}
            </p>
            {item.answerForm !== null && (
              <div className="pm-leaf">
                <p className="pm-form">
                  答えの形：{FORM_LABEL[item.answerForm]}
                  {item.charLimit !== null && ` · 字数の指定 ${item.charLimit} 字`}
                </p>
                {!showAnswers ? null : onAnswer ? (
                  <AnswerInput item={item} name={name} value={value} onChange={(t) => onAnswer(item.id, t)} />
                ) : (
                  <p className="pm-my-answer">
                    午後の答え：{value ? value : <span className="muted">（書いていません）</span>}
                  </p>
                )}
                {showAnswers && item.charLimit !== null && <CharCount text={value} limit={item.charLimit} />}
                {revealed && <RevealOf data={revealed} citation={citation} name={name} />}
                {revealed && scores && onScore && (
                  <ScoreControls
                    data={revealed}
                    name={name}
                    score={scores[item.id] ?? { selfScore: null, points: [] }}
                    onScore={(s) => onScore(item.id, s)}
                  />
                )}
              </div>
            )}
          </li>
        )
      })}
    </ol>
  )
}

export function PmCaseReview({ review }: { review: PmReveal['caseReview'] }) {
  if (!review) return null
  return (
    <section className="pm-case-review" aria-label="出題趣旨と採点講評の要約">
      <h2>出題趣旨と採点講評の要約</h2>
      <h3>出題趣旨（要約）</h3>
      <p>{review.intent}</p>
      {review.review !== null && (
        <>
          <h3>採点講評（要約）</h3>
          <p>{review.review}</p>
        </>
      )}
      <p className="citation">出典：{review.source}</p>
    </section>
  )
}
