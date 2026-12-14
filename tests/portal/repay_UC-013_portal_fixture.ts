import { expect } from 'vitest'
import portal from '../../portal/src/index'
import targets from '../../src/shared/targets.json'
import pagesProjects from '../../scripts/pages_projects.json'
import { portalD1, sqliteOf, type DatabaseSync } from './repay_UC-014_sqlite_d1'

export type PortalEnv = Parameters<typeof portal.request>[2]

export const SESSION_COOKIE = 'mb_session'
export const SHARED_SECRET = 'shared'
export const WRONG_SECRET = 'chigau-aikotoba'

export const PORTAL_URL = (targets as unknown as { _portal: { url: string; name: string } })._portal.url
export const learningUrl = (key: string) => (pagesProjects as unknown as Record<string, { url?: string }>)[key]?.url ?? ''

export const YUDAI = { email: 'yudai@example.com', name: '山田 太郎', password: 'harunokaze8', grants: ['ip', 'ap'] }
export const HANAKO = { email: 'hanako@example.com', name: '鈴木 花子', password: 'fuyunoyuki7', grants: ['ip'] }
export const GRANTED = 'ip'
export const ALSO_GRANTED = 'ap'
export const NOT_GRANTED = 'itc'
export const UNKNOWN_LEARNING = 'zzz'

const ADMIN = { id: 'acc-admin', email: 'admin@example.com', name: '管理者', sessionId: 'sess-admin' }
export const FAR_FUTURE = 4_100_000_000_000

const assets = { fetch: async () => new Response('') }

export const JAPANESE = /[ぁ-んァ-ヶ一-龥]/

export const jsonInit = (method: string, body: unknown, cookie?: string): RequestInit => ({
  method,
  headers: { 'Content-Type': 'application/json', ...(cookie === undefined ? {} : { Cookie: `${SESSION_COOKIE}=${cookie}` }) },
  body: typeof body === 'string' ? body : JSON.stringify(body),
})

export const sessionCookieOf = (res: Response): string => {
  const header = res.headers.getSetCookie().find((cookie) => cookie.startsWith(`${SESSION_COOKIE}=`))
  expect(header, `応答に ${SESSION_COOKIE} の Set-Cookie が無い`).toBeDefined()
  return header!.split(';')[0].slice(SESSION_COOKIE.length + 1)
}

export const expectError = async (res: Response, status: number, label: string): Promise<string> => {
  expect(res.status, label).toBe(status)
  const body = (await res.json()) as Record<string, unknown>
  expect(Object.keys(body).sort(), `${label}: 本文が {error, code} だけでない`).toEqual(['code', 'error'])
  expect(typeof body.error, `${label}: error が文字列でない`).toBe('string')
  return body.error as string
}

export const locationOf = (res: Response, label: string): URL => {
  expect(res.status, `${label}: 302 でない`).toBe(302)
  const location = res.headers.get('Location')
  expect(location, `${label}: Location が無い`).toBeTruthy()
  return new URL(location!, PORTAL_URL)
}

export type CodeRow = { code: string; account_id: string; learning: string; expires_at: number; used_at: number | null }

export class Portal {
  readonly env: PortalEnv
  readonly sqlite: DatabaseSync

  private constructor(readonly db: D1Database) {
    this.env = { DB: db, ASSETS: assets, SSO_SECRET: SHARED_SECRET } as unknown as PortalEnv
    this.sqlite = sqliteOf(db)
  }

  static async open(): Promise<Portal> {
    const db = await portalD1()
    const sqlite = sqliteOf(db)
    sqlite
      .prepare('insert into accounts (id, email, name, password_hash, role) values (?, ?, ?, ?, ?)')
      .run(ADMIN.id, ADMIN.email, ADMIN.name, 'not-used-for-login', 'ADMIN')
    sqlite.prepare('insert into sessions (id, account_id, expires_at) values (?, ?, ?)').run(ADMIN.sessionId, ADMIN.id, FAR_FUTURE)
    const p = new Portal(db)
    await p.createAccount(YUDAI)
    await p.createAccount(HANAKO)
    return p
  }

  request(path: string, init: RequestInit = {}) {
    return portal.request(path, init, this.env)
  }

  async createAccount(account: { email: string; name: string; password: string; grants: string[] }) {
    const res = await this.request('/api/admin/accounts', jsonInit('POST', account, ADMIN.sessionId))
    expect(res.status, `仕込み: ${account.email} のアカウントを作れない`).toBe(201)
  }

  login(body: unknown) {
    return this.request('/api/login', jsonInit('POST', body))
  }

  async session(account: { email: string; password: string } = YUDAI): Promise<string> {
    const res = await this.login({ email: account.email, password: account.password })
    expect(res.status, `仕込み: ${account.email} でログインできない`).toBe(200)
    return sessionCookieOf(res)
  }

  me(cookie?: string) {
    return this.request('/api/me', cookie === undefined ? {} : { headers: { Cookie: `${SESSION_COOKIE}=${cookie}` } })
  }

  logout(cookie?: string) {
    return this.request('/api/logout', { method: 'POST', ...(cookie === undefined ? {} : { headers: { Cookie: `${SESSION_COOKIE}=${cookie}` } }) })
  }

  learnings() {
    return this.request('/api/learnings')
  }

  startSso(query: string, cookie?: string) {
    return this.request(`/sso/start?${query}`, cookie === undefined ? {} : { headers: { Cookie: `${SESSION_COOKIE}=${cookie}` } })
  }

  async issueCode(cookie: string, app: string = GRANTED): Promise<string> {
    const location = locationOf(await this.startSso(`app=${app}`, cookie), `仕込み: ${app} のコードの発行`)
    const code = location.searchParams.get('code')
    expect(code, `仕込み: 戻し先の URL にコードが付いていない（${location.href}）`).toBeTruthy()
    return code!
  }

  exchange(body: Record<string, unknown>) {
    return this.request('/api/sso/exchange', jsonInit('POST', body))
  }

  exchangeWithSecret(body: Record<string, unknown>) {
    return this.exchange({ secret: SHARED_SECRET, ...body })
  }

  async accountId(account: { email: string; password: string } = YUDAI): Promise<string> {
    const res = await this.login({ email: account.email, password: account.password })
    const body = (await res.json()) as { account: { id: string } }
    return body.account.id
  }

  codeRows(): CodeRow[] {
    return this.sqlite.prepare('select code, account_id, learning, expires_at, used_at from sso_codes').all() as CodeRow[]
  }

  codeRow(code: string): CodeRow | undefined {
    return this.sqlite.prepare('select code, account_id, learning, expires_at, used_at from sso_codes where code = ?').get(code) as CodeRow | undefined
  }

  sessionCount(accountId?: string): number {
    const row = (
      accountId === undefined
        ? this.sqlite.prepare("select count(*) as n from sessions where account_id <> 'acc-admin'").get()
        : this.sqlite.prepare('select count(*) as n from sessions where account_id = ?').get(accountId)
    ) as { n: number }
    return Number(row.n)
  }

  expireCode(code: string) {
    const row = this.codeRow(code)
    expect(row, `仕込み: コード ${code} の行が無い`).toBeDefined()
    const now = row!.expires_at > 1e11 ? Date.now() : Math.floor(Date.now() / 1000)
    this.sqlite.prepare('update sso_codes set expires_at = ? where code = ?').run(now - 1, code)
  }

  expiredSession(accountId: string): string {
    const id = `sess-expired-${accountId}`
    this.sqlite.prepare('insert into sessions (id, account_id, expires_at) values (?, ?, ?)').run(id, accountId, 1)
    return id
  }

  revokeGrant(accountId: string, learning: string) {
    this.sqlite.prepare('delete from grants where account_id = ? and learning = ?').run(accountId, learning)
  }
}
