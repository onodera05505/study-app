import { useLayoutEffect, useRef } from 'react'
import { Link } from 'react-router-dom'
import { Inline, Markdown } from './Markdown'
import {
  PM_ANSWER_MAX_LENGTH,
  PM_SCORE_MARK,
  countChars,
  joinPmChoices,
  splitPmChoices,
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

const OWN_NOTE = 'このアプリが書いた物（公開元が公表した物ではありません）'

function pathOf(item: PmItem, byId: Map<string, PmItem>): string {
  const labels: string[] = []
  let cur: PmItem | undefined = item
  while (cur) {
    labels.unshift(cur.label)
    cur = cur.parentId ? byId.get(cur.parentId) : undefined
  }
  return labels.join(' ')
}

const choosesMany = (item: PmItem) => item.choose === 'many'

function OneChoiceInput({
  item,
  choices,
  label,
  value,
  onChange,
}: {
  item: PmItem
  choices: Record<string, string>
  label: string
  value: string
  onChange: (text: string) => void
}) {
  return (
    <div className="pm-choices" role="radiogroup" aria-label={label} data-testid="savePmAnswers.answers">
      {Object.entries(choices).map(([mark, text]) => (
        <label key={mark} className={`pm-choice ${value === mark ? 'on' : ''}`}>
          <input
            type="radio"
            name={`pm-answer-${item.id}`}
            value={mark}
            checked={value === mark}
            onChange={() => onChange(mark)}
          />
          <b>{mark}</b> <Inline text={text} />
        </label>
      ))}
    </div>
  )
}

function ManyChoiceInput({
  choices,
  label,
  value,
  onChange,
}: {
  choices: Record<string, string>
  label: string
  value: string
  onChange: (text: string) => void
}) {
  const picked = new Set(splitPmChoices(value))
  const toggle = (mark: string, on: boolean) => {
    const next = new Set(picked)
    if (on) next.add(mark)
    else next.delete(mark)
    onChange(joinPmChoices(choices, next))
  }
  return (
    <div className="pm-choices" role="group" aria-label={label} data-testid="savePmAnswers.answers">
      {Object.entries(choices).map(([mark, text]) => (
        <label key={mark} className={`pm-choice ${picked.has(mark) ? 'on' : ''}`}>
          <input type="checkbox" value={mark} checked={picked.has(mark)} onChange={(e) => toggle(mark, e.target.checked)} />
          <b>{mark}</b> <Inline text={text} />
        </label>
      ))}
    </div>
  )
}

function TextAnswer({ label, value, onChange }: { label: string; value: string; onChange: (text: string) => void }) {
  const ref = useRef<HTMLTextAreaElement | null>(null)
  useLayoutEffect(() => {
    const el = ref.current!
    el.style.height = 'auto'
    el.style.height = `${el.scrollHeight}px`
  }, [value])
  return (
    <textarea
      ref={ref}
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
    return choosesMany(item) ? (
      <ManyChoiceInput choices={item.choices} label={label} value={value} onChange={onChange} />
    ) : (
      <OneChoiceInput item={item} choices={item.choices} label={label} value={value} onChange={onChange} />
    )
  }
  if (item.answerForm === 'text') return <TextAnswer label={label} value={value} onChange={onChange} />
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

function ChoiceList({ choices }: { choices: Record<string, string> }) {
  return (
    <ul className="pm-choice-list" aria-label="解答群">
      {Object.entries(choices).map(([mark, text]) => (
        <li key={mark}>
          <b>{mark}</b> <Inline text={text} />
        </li>
      ))}
    </ul>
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

function PointsOf({
  data,
  score,
  onScore,
}: {
  data: PmRevealItem
  score: PmScoreDraft
  onScore: (score: PmScoreDraft) => void
}) {
  if (data.points.length === 0) return <p className="muted">この設問の採点の観点はまだありません。</p>
  return (
    <>
      {data.points.map((p) => (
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
          <span>
            <Inline text={p.text} code />
          </span>
        </label>
      ))}
    </>
  )
}

function RevealOf({
  data,
  citation,
  name,
  score,
  onScore,
}: {
  data: PmRevealItem
  citation: string
  name: string
  score: PmScoreDraft
  onScore: (score: PmScoreDraft) => void
}) {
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
      <div className="pm-own">
        <p className="pm-own-note">{OWN_NOTE}</p>
        <section className="pm-own-part" aria-label={`${name}の午後の解説`}>
          <h4>午後の解説</h4>
          {e ? (
            <>
              {e.whereToRead.length > 0 && (
                <p>
                  読む所：
                  {e.whereToRead.map((w) => ('heading' in w ? `〔${w.heading}〕` : w.figure)).join('・')}
                </p>
              )}
              <Markdown source={e.reasoning} code />
              {e.pitfalls.length > 0 && (
                <>
                  <h5>ありがちな誤り</h5>
                  <ul className="pm-pitfalls">
                    {e.pitfalls.map((p, i) => (
                      <li key={i}>
                        <Markdown source={p} code />
                      </li>
                    ))}
                  </ul>
                </>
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
        </section>
        <section className="pm-own-part" aria-label={`${name}の採点の観点`}>
          <h4>採点の観点</h4>
          <PointsOf data={data} score={score} onScore={onScore} />
        </section>
      </div>
    </div>
  )
}

function StageControls({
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
  )
}

function chooseNote(item: PmItem): string {
  if (item.answerForm !== 'choice') return ''
  return choosesMany(item) ? ' · 解答群から 2 つ以上を選べます' : ' · 解答群から 1 つを選びます'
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
                  {chooseNote(item)}
                </p>
                {item.answerForm === 'choice' && item.choices && !(showAnswers && onAnswer) && (
                  <ChoiceList choices={item.choices} />
                )}
                {!showAnswers ? null : onAnswer ? (
                  <AnswerInput item={item} name={name} value={value} onChange={(t) => onAnswer(item.id, t)} />
                ) : (
                  <p className="pm-my-answer">
                    <span className="pm-my-answer-head">あなたの答え</span>
                    {value ? value : <span className="muted">（書いていません）</span>}
                  </p>
                )}
                {showAnswers && item.charLimit !== null && <CharCount text={value} limit={item.charLimit} />}
                {revealed && scores && onScore && (
                  <>
                    <RevealOf
                      data={revealed}
                      citation={citation}
                      name={name}
                      score={scores[item.id] ?? { selfScore: null, points: [] }}
                      onScore={(sc) => onScore(item.id, sc)}
                    />
                    <StageControls
                      data={revealed}
                      name={name}
                      score={scores[item.id] ?? { selfScore: null, points: [] }}
                      onScore={(sc) => onScore(item.id, sc)}
                    />
                  </>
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
      <Markdown source={review.intent} code />
      {review.review !== null && (
        <>
          <h3>採点講評（要約）</h3>
          <Markdown source={review.review} code />
        </>
      )}
      <p className="citation">出典：{review.source}</p>
    </section>
  )
}
