export function TierText({ label }: { label: string }) {
  const m = label.match(/^(★+)(\s*)(.*)$/)
  if (!m) return <>{label}</>
  return (
    <>
      <span className="rm-tier-star">{m[1]}</span>
      {m[2]}
      {m[3]}
    </>
  )
}

export function TierBadge({ level, label }: { level: number | null | undefined; label: string }) {
  return (
    <span className={`rm-tier t-${level ?? 0}`}>
      <TierText label={label} />
    </span>
  )
}

export function TierMark({ level, label }: { level: number | null | undefined; label: string }) {
  const stars = label.match(/^★+/)?.[0]
  if (!stars)
    return (
      <span className={`rm-tier t-${level ?? 0}`} title={label}>
        {label}
      </span>
    )
  return (
    <span className={`rm-tier-mark t-${level ?? 0}`} title={label}>
      <span aria-hidden="true">{stars}</span>
      <span className="sr-only">{label}</span>
    </span>
  )
}

export function TierStars({ label }: { label: string }) {
  const stars = label.match(/^★+/)?.[0]
  if (!stars) return <>{label}</>
  return (
    <>
      <span className="rm-tier-star" aria-hidden="true">
        {stars}
      </span>
      <span className="sr-only">{label}</span>
    </>
  )
}
