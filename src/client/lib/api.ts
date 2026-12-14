import { touchStorage } from './storage'

const TOKEN_KEY = 'study-app.token'

export function getToken(): string | null {
  try {
    return localStorage.getItem(TOKEN_KEY)
  } catch {
    return null
  }
}
export function setToken(token: string): string {
  touchStorage(() => localStorage.setItem(TOKEN_KEY, token))
  return token
}
export function getUserName(): string | null {
  const token = getToken()
  if (!token) return null
  try {
    const payload = token.split('.')[1]
    const json = atob(payload.replace(/-/g, '+').replace(/_/g, '/'))
    const name = (JSON.parse(decodeURIComponent(escape(json))) as { name?: string }).name
    return typeof name === 'string' && name ? name : null
  } catch {
    return null
  }
}

export function clearToken() {
  try {
    localStorage.removeItem(TOKEN_KEY)
  } catch {
  }
  clearLastTopic()
}

const EXPIRED_KEY = 'study-app.sessionExpired'

function markSessionExpired() {
  try {
    sessionStorage.setItem(EXPIRED_KEY, '1')
  } catch {
  }
}

export function takeSessionExpired(): boolean {
  try {
    const hit = sessionStorage.getItem(EXPIRED_KEY) === '1'
    if (hit) sessionStorage.removeItem(EXPIRED_KEY)
    return hit
  } catch {
    return false
  }
}

export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number | undefined,
    readonly body: any,
  ) {
    super(message)
  }
}

function parseBody(text: string, ok: boolean): any {
  if (!text) return null
  try {
    return JSON.parse(text)
  } catch (e) {
    if (ok) throw e
    return null
  }
}

export async function api<T = any>(
  path: string,
  init: { method?: string; body?: unknown; anonymous?: boolean } = {},
): Promise<T> {
  const token = init.anonymous ? null : getToken()
  let res: Response
  try {
    res = await fetch(`/api${path}`, {
      method: init.method ?? 'GET',
      headers: {
        ...(init.body ? { 'Content-Type': 'application/json' } : {}),
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: init.body ? JSON.stringify(init.body) : undefined,
    })
  } catch {
    throw new ApiError(
      '通信できませんでした。電波の状態を確認して、もう一度お試しください。',
      undefined,
      null,
    )
  }
  const text = await res.text()
  const data = parseBody(text, res.ok)
  if (!res.ok) {
    if (res.status === 401 && !init.anonymous) {
      if (token) markSessionExpired()
      clearToken()
    }
    throw new ApiError(data?.error ?? '通信に失敗しました', res.status, data)
  }
  return data as T
}

const memo = new Map<string, Promise<unknown>>()

export function invalidateCached() {
  memo.clear()
}

export function apiCached<T = any>(path: string): Promise<T> {
  const hit = memo.get(path)
  if (hit) return hit as Promise<T>
  const p = api<T>(path).catch((e) => {
    memo.delete(path)
    throw e
  })
  memo.set(path, p)
  return p
}

const LAST_TOPIC_KEY = 'study-app.lastTopic'

export type LastTopic = { id: number; term: string; middle: string; middleNo: number }

function isLastTopic(v: unknown): v is LastTopic {
  if (!v || typeof v !== 'object') return false
  const t = v as Record<string, unknown>
  return (
    Number.isInteger(t.id) && (t.id as number) >= 1 &&
    typeof t.term === 'string' && t.term !== '' &&
    typeof t.middle === 'string' && t.middle !== '' &&
    Number.isInteger(t.middleNo) && (t.middleNo as number) >= 1
  )
}

export function getLastTopic(): LastTopic | null {
  try {
    const raw = localStorage.getItem(LAST_TOPIC_KEY)
    if (!raw) return null
    const v: unknown = JSON.parse(raw)
    return isLastTopic(v) ? v : null
  } catch {
    return null
  }
}

export function clearLastTopic() {
  try {
    localStorage.removeItem(LAST_TOPIC_KEY)
  } catch {
  }
}

export function setLastTopic(t: LastTopic): LastTopic {
  touchStorage(() => localStorage.setItem(LAST_TOPIC_KEY, JSON.stringify(t)))
  return t
}

export type Field = {
  field: string
  topics: number
  questions: number
  understood: number
  partly: number
  untouched: number
  unanswered: number
}

export type StatusValue = 0 | 1 | 2 | 3

export type StatusSource = 'auto' | 'override'

export type FrequencyTier = 1 | 2 | 3

export type TopicRow = {
  id: number
  term: string
  subtitle: string | null
  questionCount: number
  frequencyTier: FrequencyTier | null
  status: StatusValue | null
  statusSource: StatusSource | null
  field: string
  middle: string
  itemNo: number | null
  itemName: string
  groupNo: number | null
  isNew: number
}

export type UnitStructure = {
  overview: string
  groups: { no: number; name: string; description: string }[]
}

export type TopicLink = {
  id: number
  term: string
  questionCount: number
  frequencyTier: FrequencyTier | null
}

export const STATUS_LABEL: Record<number, string> = {
  0: '未',
  1: '未理解',
  2: 'やや理解',
  3: '理解',
}

export const STATUS_SOURCE_LABEL: Record<StatusSource, string> = {
  auto: '回答の履歴からの判定',
  override: '本人の上書き',
}

export const STATUS_CLASS: Record<number, string> = {
  1: 'status-1',
  2: 'status-2',
  3: 'status-3',
}
