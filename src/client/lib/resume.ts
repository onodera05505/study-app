export type ResumeLinkState = { fromResumeLink: true }

export const RESUME_LINK_STATE: ResumeLinkState = { fromResumeLink: true }

export function isFromResumeLink(state: unknown): boolean {
  return !!state && typeof state === 'object' && (state as Partial<ResumeLinkState>).fromResumeLink === true
}

export type ResumeGoneState = { resumeGone: { term: string | null } }

export function resumeGoneOf(state: unknown): { term: string | null } | null {
  if (!state || typeof state !== 'object') return null
  const g = (state as Partial<ResumeGoneState>).resumeGone
  return g && typeof g === 'object' ? { term: typeof g.term === 'string' ? g.term : null } : null
}
