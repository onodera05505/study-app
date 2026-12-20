import { STATUS_LABEL, STATUS_SOURCE_LABEL, type FrequencyTier, type StatusSource } from '../lib/api'

const STATUS_MARK: Record<number, string> = { 0: '・', 1: '－', 2: '△', 3: '◎' }

export function StatusBadge({ status }: { status: number | null | undefined }) {
  const s = status ?? 1
  return (
    <span className={`status-badge st-${s}`} aria-label={`理解度: ${STATUS_LABEL[s]}`}>
      <span className="status-mark" aria-hidden="true">{STATUS_MARK[s]}</span> {STATUS_LABEL[s]}
    </span>
  )
}

export function statusRowClass(status: number | null | undefined, extra = ''): string {
  return `row st-${status ?? 1}${extra ? ' ' + extra : ''}`
}

export function TopicUnderstanding({ status, source }: { status: number; source: StatusSource }) {
  return (
    <p className="topic-understanding">
      <span className="lab">理解度</span>
      <StatusBadge status={status} />
      <span className="topic-understanding-source">{STATUS_SOURCE_LABEL[source]}</span>
    </p>
  )
}

export function FrequencyMark({ tier }: { tier: FrequencyTier | null | undefined }) {
  if (!tier) return null
  return (
    <span className={`freq-mark f-${tier}`} title="出題回数の印">
      {'★'.repeat(tier)}
    </span>
  )
}

export const SYLLABUS_TOPIC = 'シラバスを補う論点'

export function SyllabusTopicMark() {
  return (
    <span className="syllabus-mark" title="過去問ではまだ出題されていない範囲を学ぶ論点">
      {SYLLABUS_TOPIC}
    </span>
  )
}

export function StatusChoice({ status, onChoose }: { status: number; onChoose: (next: number) => void }) {
  return (
    <span className="seg status-choice" role="group" aria-label="理解度">
      {[1, 2, 3].map((s) => (
        <button key={s} type="button" aria-pressed={status === s} onClick={() => onChoose(s)}>
          {STATUS_LABEL[s]}
        </button>
      ))}
    </span>
  )
}
