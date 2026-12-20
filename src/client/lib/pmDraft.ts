import type { PmAnswer } from './pmApi'
import { touchStorage } from './storage'

export type PmDraft = { attemptId: string; answers: PmAnswer[]; savedAt: number }

const KEY_PREFIX = 'study-app:pm-draft:'

const keyOf = (attemptId: string) => `${KEY_PREFIX}${attemptId}`

function isAnswer(v: unknown): v is PmAnswer {
  if (!v || typeof v !== 'object') return false
  const a = v as Record<string, unknown>
  return Object.keys(a).length === 2 && typeof a.itemId === 'string' && typeof a.text === 'string'
}

function draftOf(raw: string | null, attemptId: string): PmDraft | null {
  if (!raw) return null
  let v: unknown
  try {
    v = JSON.parse(raw)
  } catch {
    return null
  }
  if (!v || typeof v !== 'object') return null
  const d = v as Record<string, unknown>
  const ok =
    d.attemptId === attemptId &&
    Array.isArray(d.answers) &&
    d.answers.every(isAnswer) &&
    Number.isInteger(d.savedAt) &&
    (d.savedAt as number) >= 0
  return ok ? { attemptId, answers: d.answers as PmAnswer[], savedAt: d.savedAt as number } : null
}

export function getPmDraft(attemptId: string): PmDraft | null {
  return draftOf(touchStorage(() => localStorage.getItem(keyOf(attemptId))), attemptId)
}

export function setPmDraft(draft: PmDraft): PmDraft | null {
  const key = keyOf(draft.attemptId)
  if (draft.answers.length === 0) {
    touchStorage(() => localStorage.removeItem(key))
    return null
  }
  const stored: PmDraft = { attemptId: draft.attemptId, answers: draft.answers, savedAt: draft.savedAt }
  touchStorage(() => localStorage.setItem(key, JSON.stringify(stored)))
  return stored
}

export function answersToShow(
  saved: { answers: PmAnswer[]; savedAt: number | null },
  draft: PmDraft | null,
): PmAnswer[] {
  if (draft && (saved.savedAt === null || draft.savedAt >= saved.savedAt)) return draft.answers
  return saved.answers
}
