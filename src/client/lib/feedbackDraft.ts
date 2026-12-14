import { touchStorage } from './storage'

const DRAFT_KEY = 'study-app:feedback-draft'

export function getFeedbackDraft(): string {
  return touchStorage(() => sessionStorage.getItem(DRAFT_KEY)) ?? ''
}

export function setFeedbackDraft(body: string): string {
  touchStorage(() => {
    if (body) sessionStorage.setItem(DRAFT_KEY, body)
    else sessionStorage.removeItem(DRAFT_KEY)
  })
  return body
}
