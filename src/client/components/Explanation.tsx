import { Inline, Markdown } from './Markdown'
import { TermPop } from './TermPop'

export type ExplanationChoice = { label: string; term: string | null; note: string }
export type ExplanationData = { correctReason: string; choices: ExplanationChoice[] }

export function Explanation({
  data,
  answer,
}: {
  data: ExplanationData | null | undefined
  answer?: string | null
}) {
  if (!data) return null
  return (
    <div className="expl">
      <div className="expl-head">解説</div>
      <Markdown source={data.correctReason} className="expl-reason" />
      <div className="expl-choices">
        {data.choices.map((c) => (
          <div key={c.label} className={`expl-choice ${c.label === answer ? 'correct' : ''}`}>
            <b>{c.label}</b>
            <span>
              {c.term && (
                <>
                  <TermPop term={c.term} />
                  <span className="expl-dash"> — </span>
                </>
              )}
              <Inline text={c.note} />
            </span>
          </div>
        ))}
      </div>
    </div>
  )
}
