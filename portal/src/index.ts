import { Hono } from 'hono'
import type { Context, Next } from 'hono'
import { deleteCookie, getCookie, setCookie } from 'hono/cookie'
import { secureHeaders } from 'hono/secure-headers'
import { z } from 'zod'
import { hashPassword, verifyPassword } from '../../src/server/lib/auth'
import { ErrorCode, refuse } from '../../src/server/lib/refusal'
import learnings from './learnings.json'

type Bindings = { DB: D1Database; ASSETS: Fetcher; SSO_SECRET?: string }
type Account = { id: string; email: string; name: string; role: string; password_hash?: string }
type Variables = { account: Account }
type AppEnv = { Bindings: Bindings; Variables: Variables }

export type Learning = { key: string; brand: string; url: string; kind: string; desc: string }
const LEARNINGS = learnings as Learning[]

const SESSION_COOKIE = 'mb_session'
const SESSION_DAYS = 30
const CODE_TTL_SEC = 120
const now = () => Math.floor(Date.now() / 1000)
const emailOk = (s: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s)

const NAME_MSG = '名前を 50 文字以内で入れてください'
const GRANTS_MSG = '権限の学びが正しくありません'
const ROLE_MSG = '役割は管理者か利用者のどちらかにしてください'
const NEW_PASSWORD_MSG = '新しいパスワードは 8 文字以上 200 文字以内にしてください'
const LOGIN_MSG = 'メールアドレスとパスワードを入れてください'
const ME_PASSWORD_MSG = '現在のパスワードと新しいパスワードを入れてください'

const zEmail = (message: string) => z.string({ error: message }).trim().toLowerCase().refine(emailOk, message)
const zPassword = (message: string) => z.string({ error: message }).min(8, message).max(200, message)
const zName = (message: string) => z.string({ error: message }).trim().min(1, message).max(50, message)
const zRole = z.enum(['ADMIN', 'MEMBER'], { error: ROLE_MSG })
const loginBody = z.object({
  email: zEmail(LOGIN_MSG),
  password: z.string({ error: LOGIN_MSG }).min(1, LOGIN_MSG),
})
const mePasswordBody = z.object({
  current: z.string({ error: ME_PASSWORD_MSG }).min(1, ME_PASSWORD_MSG),
  next: z.string({ error: ME_PASSWORD_MSG }).min(8, NEW_PASSWORD_MSG).max(200, NEW_PASSWORD_MSG),
})
const passwordResetBody = z.object({ password: zPassword(NEW_PASSWORD_MSG) })

const FIELD_LABEL: Record<string, string> = {
  email: 'メールアドレス',
  password: 'パスワード',
  name: 'お名前',
  secret: '合言葉',
  current: '現在のパスワード',
  next: '新しいパスワード',
  code: 'コード',
  app: '学び',
  grants: '権限の学び',
  role: '役割',
}
const JAPANESE = /[ぁ-んァ-ヶ一-龥]/

function validationMessage(err: z.ZodError): string {
  const issue = err.issues[0]
  if (issue && JAPANESE.test(issue.message)) return issue.message
  const label = FIELD_LABEL[String(issue?.path?.[0] ?? '')]
  return label ? `${label}の入力が正しくありません` : '入力が正しくありません'
}

async function parseBody<S extends z.ZodType>(
  c: Context<AppEnv>,
  schema: S,
): Promise<{ ok: true; data: z.output<S> } | { ok: false; res: Response }> {
  const parsed = schema.safeParse(await c.req.json().catch(() => null))
  if (!parsed.success) return { ok: false, res: refuse(c, ErrorCode.INVALID_INPUT, { error: validationMessage(parsed.error), status: 400 }) }
  return { ok: true, data: parsed.data }
}

export function createApp(registry: Learning[]) {
  const learningOf = (key: string) => registry.find((l) => l.key === key)

  const zGrants = z
    .array(z.string(), { error: GRANTS_MSG })
    .refine((keys) => keys.every((k) => !!learningOf(k)), GRANTS_MSG)
    .transform((keys) => [...new Set(keys)])

  const exchangeBody = z.object({
    code: z.string({ error: 'コードが正しくありません' }).min(1, 'コードが正しくありません'),
    app: z.string({ error: '学びの指定が正しくありません' }).min(1, '学びの指定が正しくありません').refine((k) => !!learningOf(k), '知らない学びです'),
  })
  const accountCreateBody = z.object({
    email: zEmail('メールアドレスの形式が正しくありません'),
    name: zName(NAME_MSG),
    password: zPassword('初期パスワードは 8 文字以上 200 文字以内にしてください'),
    grants: zGrants.default([]),
  })
  const accountUpdateBody = z.object({
    name: zName(NAME_MSG).optional(),
    role: zRole.optional(),
    grants: zGrants.optional(),
  })

  const app = new Hono<AppEnv>()

  app.use(
    '*',
    secureHeaders({
      contentSecurityPolicy: {
        defaultSrc: ["'self'"],
        scriptSrc: ["'self'"],
        styleSrc: ["'self'", "'unsafe-inline'"],
        imgSrc: ["'self'", 'data:'],
        connectSrc: ["'self'"],
        frameAncestors: ["'none'"],
        objectSrc: ["'none'"],
        baseUri: ["'self'"],
      },
      strictTransportSecurity: 'max-age=31536000; includeSubDomains',
      xFrameOptions: 'DENY',
      xContentTypeOptions: 'nosniff',
      referrerPolicy: 'strict-origin-when-cross-origin',
    }),
  )

  async function accountOf(env: Bindings, sessionId: string | undefined): Promise<Account | null> {
    if (!sessionId) return null
    const row = await env.DB.prepare(
      `SELECT a.id, a.email, a.name, a.role FROM sessions s JOIN accounts a ON a.id = s.account_id
        WHERE s.id = ? AND s.expires_at > ?`,
    )
      .bind(sessionId, now())
      .first<Account>()
    return row ?? null
  }

  async function grantsOf(env: Bindings, accountId: string): Promise<string[]> {
    const rows = await env.DB.prepare(`SELECT learning FROM grants WHERE account_id = ? ORDER BY learning`).bind(accountId).all<{ learning: string }>()
    return (rows.results ?? []).map((r) => r.learning)
  }

  async function openSession(c: any, accountId: string) {
    const id = crypto.randomUUID()
    const exp = now() + SESSION_DAYS * 86400
    await c.env.DB.prepare(`INSERT INTO sessions (id, account_id, expires_at) VALUES (?, ?, ?)`).bind(id, accountId, exp).run()
    setCookie(c, SESSION_COOKIE, id, { httpOnly: true, secure: new URL(c.req.url).protocol === 'https:', sameSite: 'Lax', path: '/', maxAge: SESSION_DAYS * 86400 })
  }

  const api = new Hono<AppEnv>()

  api.get('/health', (c) => c.json({ ok: true }))

  api.get('/learnings', (c) => c.json({ learnings: registry.map(({ key, brand, kind, desc }) => ({ key, brand, kind, desc })) }))

  api.post('/login', async (c) => {
    const p = await parseBody(c, loginBody)
    if (!p.ok) return p.res
    const { email, password } = p.data
    if (password.length > 200) return refuse(c, ErrorCode.UNAUTHENTICATED, { error: 'メールアドレスまたはパスワードが違います', status: 401 })
    const acc = await c.env.DB.prepare(`SELECT id, email, name, role, password_hash FROM accounts WHERE email = ?`).bind(email).first<Account>()
    const ok = acc && (await verifyPassword(password, acc.password_hash!))
    if (!acc || !ok) return refuse(c, ErrorCode.UNAUTHENTICATED, { error: 'メールアドレスまたはパスワードが違います', status: 401 })
    await openSession(c, acc.id)
    return c.json({ account: { id: acc.id, email: acc.email, name: acc.name, role: acc.role }, grants: await grantsOf(c.env, acc.id) })
  })

  api.post('/sso/exchange', async (c) => {
    const secret = ((await c.req.json().catch(() => null)) as { secret?: unknown } | null)?.secret
    if (!c.env.SSO_SECRET || typeof secret !== 'string' || secret !== c.env.SSO_SECRET) return refuse(c, ErrorCode.FORBIDDEN, { error: '不正な要求です', status: 403 })
    const p = await parseBody(c, exchangeBody)
    if (!p.ok) return p.res
    const { code, app: learningKey } = p.data
    const row = await c.env.DB.prepare(
      `SELECT s.code, s.account_id, s.learning, s.expires_at, s.used_at, a.email, a.name
         FROM sso_codes s JOIN accounts a ON a.id = s.account_id WHERE s.code = ?`,
    )
      .bind(code)
      .first<{ code: string; account_id: string; learning: string; expires_at: number; used_at: number | null; email: string; name: string }>()
    if (!row || row.learning !== learningKey || row.used_at || row.expires_at < now()) return refuse(c, ErrorCode.UNAUTHENTICATED, { error: 'コードが無効です。もう一度ログインしてください', status: 401 })
    const grant = await c.env.DB.prepare(`SELECT 1 AS ok FROM grants WHERE account_id = ? AND learning = ?`).bind(row.account_id, learningKey).first()
    if (!grant) return refuse(c, ErrorCode.FORBIDDEN, { error: 'この学びの権限がありません', status: 403 })
    await c.env.DB.prepare(`UPDATE sso_codes SET used_at = ? WHERE code = ?`).bind(now(), code).run()
    return c.json({ email: row.email, name: row.name })
  })

  const requireLogin = async (c: Context<AppEnv>, next: Next) => {
    const acc = await accountOf(c.env, getCookie(c, SESSION_COOKIE))
    if (!acc) return refuse(c, ErrorCode.UNAUTHENTICATED, { error: 'ログインが必要です', status: 401 })
    c.set('account', acc)
    await next()
  }
  for (const path of ['/logout', '/me', '/me/*', '/admin/*']) api.use(path, requireLogin)

  api.post('/logout', async (c) => {
    const sid = getCookie(c, SESSION_COOKIE)
    if (sid) await c.env.DB.prepare(`DELETE FROM sessions WHERE id = ?`).bind(sid).run()
    deleteCookie(c, SESSION_COOKIE, { path: '/' })
    return c.json({ ok: true })
  })

  api.get('/me', async (c) => {
    const a = c.get('account')
    return c.json({ account: { id: a.id, email: a.email, name: a.name, role: a.role }, grants: await grantsOf(c.env, a.id) })
  })

  api.post('/me/password', async (c) => {
    const a = c.get('account')
    const p = await parseBody(c, mePasswordBody)
    if (!p.ok) return p.res
    const { current, next: newPassword } = p.data
    const row = await c.env.DB.prepare(`SELECT password_hash FROM accounts WHERE id = ?`).bind(a.id).first<{ password_hash: string }>()
    if (!row || !(await verifyPassword(current, row.password_hash))) return refuse(c, ErrorCode.UNAUTHENTICATED, { error: '現在のパスワードが違います', status: 401 })
    await c.env.DB.prepare(`UPDATE accounts SET password_hash = ?, updated_at = ? WHERE id = ?`).bind(await hashPassword(newPassword), now(), a.id).run()
    return c.json({ ok: true })
  })

  const admin = new Hono<AppEnv>()
  admin.use('*', async (c, next) => {
    if (c.get('account').role !== 'ADMIN') return refuse(c, ErrorCode.FORBIDDEN, { error: '管理者だけが使えます', status: 403 })
    await next()
  })

  admin.get('/accounts', async (c) => {
    const rows = await c.env.DB.prepare(
      `SELECT a.id, a.email, a.name, a.role, a.created_at AS createdAt,
              (SELECT GROUP_CONCAT(g.learning) FROM grants g WHERE g.account_id = a.id) AS grants
         FROM accounts a ORDER BY a.created_at`,
    ).all<{ id: string; email: string; name: string; role: string; createdAt: number; grants: string | null }>()
    return c.json({
      accounts: (rows.results ?? []).map((r) => ({
        id: r.id,
        email: r.email,
        name: r.name,
        role: r.role,
        createdAt: r.createdAt,
        grants: r.grants ? r.grants.split(',').sort() : [],
      })),
    })
  })

  admin.post('/accounts', async (c) => {
    const p = await parseBody(c, accountCreateBody)
    if (!p.ok) return p.res
    const { email, name, password, grants } = p.data
    const role = 'MEMBER'
    const dup = await c.env.DB.prepare(`SELECT id FROM accounts WHERE email = ?`).bind(email).first()
    if (dup) return refuse(c, ErrorCode.CONFLICT, { error: 'このメールアドレスは登録済みです', status: 409 })
    const id = crypto.randomUUID()
    const stmts = [c.env.DB.prepare(`INSERT INTO accounts (id, email, name, password_hash, role) VALUES (?, ?, ?, ?, ?)`).bind(id, email, name, await hashPassword(password), role)]
    for (const g of grants) stmts.push(c.env.DB.prepare(`INSERT INTO grants (account_id, learning, granted_by) VALUES (?, ?, ?)`).bind(id, g, c.get('account').id))
    await c.env.DB.batch(stmts)
    return c.json({ id, email, name, role, grants }, 201)
  })

  const OTHER_ADMIN_REMAINS = `EXISTS (SELECT 1 FROM accounts WHERE role = 'ADMIN' AND id != ?)`
  const LAST_ADMIN_MSG = '最後の管理者は外せません'

  admin.put('/accounts/:id', async (c) => {
    const id = c.req.param('id')
    const p = await parseBody(c, accountUpdateBody)
    if (!p.ok) return p.res
    const { name, role, grants } = p.data
    const target = await c.env.DB.prepare(`SELECT id, role FROM accounts WHERE id = ?`).bind(id).first<{ id: string; role: string }>()
    if (!target) return refuse(c, ErrorCode.NOT_FOUND, { error: 'アカウントが見つかりません', status: 404 })
    if (role !== undefined && role !== 'ADMIN' && id === c.get('account').id) return refuse(c, ErrorCode.INVALID_INPUT, { error: '自分の管理者権限は外せません', status: 400 })
    const demotion = role === 'MEMBER'
    const guard = demotion ? ` AND ${OTHER_ADMIN_REMAINS}` : ''
    const guardArgs = demotion ? [id] : []
    const by = c.get('account').id
    const stmts: D1PreparedStatement[] = []
    if (name !== undefined) {
      stmts.push(c.env.DB.prepare(`UPDATE accounts SET name = ?, updated_at = ? WHERE id = ?${guard}`).bind(name, now(), id, ...guardArgs))
    }
    if (grants !== undefined) {
      stmts.push(c.env.DB.prepare(`DELETE FROM grants WHERE account_id = ?${guard}`).bind(id, ...guardArgs))
      for (const g of grants) {
        stmts.push(
          c.env.DB.prepare(`INSERT INTO grants (account_id, learning, granted_by) SELECT ?, ?, ?${demotion ? ` WHERE ${OTHER_ADMIN_REMAINS}` : ''}`).bind(id, g, by, ...guardArgs),
        )
      }
    }
    const roleAt = stmts.length
    if (role !== undefined) {
      stmts.push(c.env.DB.prepare(`UPDATE accounts SET role = ?, updated_at = ? WHERE id = ?${guard}`).bind(role, now(), id, ...guardArgs))
    }
    if (!stmts.length) return c.json({ ok: true })
    const results = await c.env.DB.batch(stmts)
    if (role !== undefined && !results[roleAt].meta.changes) {
      const still = await c.env.DB.prepare(`SELECT 1 AS ok FROM accounts WHERE id = ?`).bind(id).first()
      if (!still) return refuse(c, ErrorCode.NOT_FOUND, { error: 'アカウントが見つかりません', status: 404 })
      return refuse(c, ErrorCode.CONFLICT, { error: LAST_ADMIN_MSG, status: 409 })
    }
    return c.json({ ok: true })
  })

  admin.post('/accounts/:id/password', async (c) => {
    const id = c.req.param('id')
    const p = await parseBody(c, passwordResetBody)
    if (!p.ok) return p.res
    if (id === c.get('account').id) return refuse(c, ErrorCode.INVALID_INPUT, { error: '自分のパスワードはこの操作では変えられません。アカウントの欄から変えてください', status: 400 })
    const [r] = await c.env.DB.batch([
      c.env.DB.prepare(`UPDATE accounts SET password_hash = ?, updated_at = ? WHERE id = ?`).bind(await hashPassword(p.data.password), now(), id),
      c.env.DB.prepare(`DELETE FROM sessions WHERE account_id = ?`).bind(id),
    ])
    if (!r.meta.changes) return refuse(c, ErrorCode.NOT_FOUND, { error: 'アカウントが見つかりません', status: 404 })
    return c.json({ ok: true })
  })

  admin.delete('/accounts/:id', async (c) => {
    const id = c.req.param('id')
    if (id === c.get('account').id) return refuse(c, ErrorCode.INVALID_INPUT, { error: '自分は削除できません', status: 400 })
    const r = await c.env.DB.prepare(`DELETE FROM accounts WHERE id = ? AND (role != 'ADMIN' OR ${OTHER_ADMIN_REMAINS})`).bind(id, id).run()
    if (r.meta.changes) return c.json({ ok: true })
    const still = await c.env.DB.prepare(`SELECT 1 AS ok FROM accounts WHERE id = ?`).bind(id).first()
    if (!still) return refuse(c, ErrorCode.NOT_FOUND, { error: 'アカウントが見つかりません', status: 404 })
    return refuse(c, ErrorCode.CONFLICT, { error: LAST_ADMIN_MSG, status: 409 })
  })

  api.route('/admin', admin)
  app.route('/api', api)

  app.get('/sso/start', async (c) => {
    const key = c.req.query('app') ?? ''
    const learning = learningOf(key)
    if (!learning) return refuse(c, ErrorCode.INVALID_INPUT, { text: '知らない学びです', status: 400 })
    const acc = await accountOf(c.env, getCookie(c, SESSION_COOKIE))
    if (!acc) return refuse(c, ErrorCode.UNAUTHENTICATED, { redirect: `/?next=${encodeURIComponent(`/sso/start?app=${key}`)}` })
    const grant = await c.env.DB.prepare(`SELECT 1 AS ok FROM grants WHERE account_id = ? AND learning = ?`).bind(acc.id, key).first()
    if (!grant) return refuse(c, ErrorCode.FORBIDDEN, { redirect: `/?denied=${encodeURIComponent(key)}` })
    const code = crypto.randomUUID()
    await c.env.DB.prepare(`INSERT INTO sso_codes (code, account_id, learning, expires_at) VALUES (?, ?, ?, ?)`).bind(code, acc.id, key, now() + CODE_TTL_SEC).run()
    return c.redirect(`${learning.url}/sso/callback?code=${encodeURIComponent(code)}`)
  })

  app.onError((err, c) => {
    console.error('unhandled error', err)
    return refuse(c, ErrorCode.INTERNAL, { error: 'サーバでエラーが発生しました', status: 500 })
  })

  app.notFound(async (c) => {
    if (c.req.path === '/api' || c.req.path.startsWith('/api/')) return refuse(c, ErrorCode.NOT_FOUND, { error: '見つかりません', status: 404 })
    const res = await c.env.ASSETS.fetch(c.req.raw)
    return new Response(res.body, res)
  })

  return app
}

const app = createApp(LEARNINGS)

export default app
