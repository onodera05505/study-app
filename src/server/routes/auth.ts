import { eq } from 'drizzle-orm'
import { Hono } from 'hono'
import { z } from 'zod'
import { schema } from '../lib/db'
import type { Bindings, Variables } from '../lib/db'
import { getDb } from '../lib/db'
import { getSecret } from '../lib/secret'
import { NOT_CONFIGURED, issueToken } from '../lib/auth'
import { bodyErrorMessage } from '../lib/body-error'
import { ErrorCode, refuse } from '../lib/refusal'

export const authRoutes = new Hono<{ Bindings: Bindings; Variables: Variables }>()

const ssoOn = (env: Bindings) => !!env.SSO_PORTAL_URL

authRoutes.get('/config', (c) => c.json({ sso: ssoOn(c.env), portal: c.env.SSO_PORTAL_URL ?? null, app: c.env.EXAM }))

const ssoBody = z.object({ code: z.string().min(1).max(100) })

authRoutes.post('/sso', async (c) => {
  const secret = getSecret(c.env)
  if (!secret) return refuse(c, ErrorCode.NOT_CONFIGURED, NOT_CONFIGURED)
  if (!ssoOn(c.env)) return refuse(c, ErrorCode.NOT_CONFIGURED, { error: 'この環境では SSO が設定されていません', status: 404 })
  if (!c.env.SSO_SECRET) return refuse(c, ErrorCode.NOT_CONFIGURED, NOT_CONFIGURED)
  const raw = await c.req.json().catch(() => null)
  const parsed = ssoBody.safeParse(raw)
  if (!parsed.success) return refuse(c, ErrorCode.INVALID_INPUT, { error: bodyErrorMessage(parsed.error, raw, { code: 'コード' }), status: 400 })
  const body = parsed.data
  let res: Response
  try {
    res = await fetch(`${c.env.SSO_PORTAL_URL!.replace(/\/$/, '')}/api/sso/exchange`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ code: body.code, app: c.env.EXAM, secret: c.env.SSO_SECRET }),
    })
  } catch {
    return refuse(c, ErrorCode.UPSTREAM_UNAVAILABLE, { error: 'まなびばに繋がりませんでした。もう一度お試しください', status: 502 })
  }
  const data = (await res.json().catch(() => null)) as { email?: string; name?: string; error?: string } | null
  if (!res.ok || !data?.email) {
    const error = data?.error ?? 'ログインに失敗しました。まなびばからやり直してください'
    if (res.status === 403) return refuse(c, ErrorCode.FORBIDDEN, { error, status: 403 })
    return refuse(c, ErrorCode.UNAUTHENTICATED, { error, status: 401 })
  }

  const db = getDb(c.env)
  const email = data.email.trim().toLowerCase()
  let user = await db.query.users.findFirst({ where: eq(schema.users.email, email) })
  if (!user) {
    user = { id: crypto.randomUUID(), email, name: (data.name ?? email).slice(0, 50), passwordHash: 'sso', role: 'MEMBER', createdAt: Math.floor(Date.now() / 1000) }
    await db.insert(schema.users).values(user)
  }
  const token = await issueToken(secret, user)
  return c.json({ token, user: { id: user.id, name: user.name, role: user.role } })
})
