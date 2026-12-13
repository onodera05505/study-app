import type { ZodError } from 'zod'

export function bodyErrorMessage(error: ZodError, raw: unknown, labels: Record<string, string>): string {
  const issue = error.issues[0]
  const key = issue?.path?.[0]
  const label = typeof key === 'string' ? labels[key] : undefined
  if (!label) return '本文の形が正しくありません'
  const given = raw !== null && typeof raw === 'object' && (raw as Record<string, unknown>)[key as string] !== undefined
  if (!given) return `${label}がありません`
  return `${label}の値が正しくありません`
}
