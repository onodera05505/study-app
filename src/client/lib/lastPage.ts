import { touchStorage } from './storage'

export type LastPage = {
  path: string
  label: string
  topicId?: number
  questionId?: string
}

const KEY = 'study-app:last-page'

export function setLastPage(p: LastPage): LastPage {
  touchStorage(() => sessionStorage.setItem(KEY, JSON.stringify(p)))
  return p
}

function isLastPage(v: unknown): v is LastPage {
  if (typeof v !== 'object' || v === null || Array.isArray(v)) return false
  const o = v as Record<string, unknown>
  if (typeof o.path !== 'string' || o.path.length === 0) return false
  if (typeof o.label !== 'string') return false
  if (o.topicId !== undefined && !(Number.isInteger(o.topicId) && (o.topicId as number) >= 1)) return false
  if (o.questionId !== undefined && !(typeof o.questionId === 'string' && o.questionId.length <= 64)) return false
  return true
}

export function getLastPage(): LastPage | null {
  const raw = touchStorage(() => sessionStorage.getItem(KEY))
  if (!raw) return null
  try {
    const v: unknown = JSON.parse(raw)
    return isLastPage(v) ? v : null
  } catch {
    return null
  }
}

export function annotateLastPage(patch: Partial<LastPage>): LastPage | null {
  const cur = getLastPage()
  if (!cur) return null
  return setLastPage({ ...cur, ...patch })
}
