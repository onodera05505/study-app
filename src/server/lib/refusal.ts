import type { Context, Env } from 'hono'
import type { ContentfulStatusCode } from 'hono/utils/http-status'
import names from '../../shared/error-codes.json'

export type ErrorCode = keyof typeof names
export const ErrorCode = names as { readonly [K in ErrorCode]: K }

const ERROR_CODE_HEADER = 'X-Error-Code'

export type Refusal =
  | { status: ContentfulStatusCode; error: string }
  | { status: ContentfulStatusCode; text: string }
  | { redirect: string }

export function refuse<E extends Env>(c: Context<E>, code: ErrorCode, how: Refusal): Response {
  const name = ErrorCode[code]
  if ('error' in how) return c.json({ error: how.error, code: name }, how.status)
  if ('text' in how) return c.text(how.text, how.status, { [ERROR_CODE_HEADER]: name })
  c.header(ERROR_CODE_HEADER, name)
  return c.redirect(how.redirect)
}
