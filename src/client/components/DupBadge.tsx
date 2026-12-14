export function DupBadge({
  timesAsked,
  otherCitations,
}: {
  timesAsked?: number
  otherCitations?: string[]
}) {
  if (!timesAsked || timesAsked <= 1) return null
  const others = (otherCitations ?? []).map((c) => c.replace(/^出典：/, ''))
  return (
    <div className="dup-badge">
      <b>同一の問題が {timesAsked} 回出題されています</b>
      {others.length > 0 && <small>他の出典：{others.join('・')}</small>}
    </div>
  )
}
