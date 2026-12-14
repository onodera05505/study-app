import { describe, expect, it } from 'vitest'
import app from '../../portal/src/index'

const BOOM = 'boom'

const brokenDb = () => {
  const boom = () => {
    throw new Error(BOOM)
  }
  return { prepare: boom, batch: boom, exec: boom, dump: boom } as unknown as D1Database
}

const assets = { fetch: async () => new Response('') }

const env = () =>
  ({ DB: brokenDb(), ASSETS: assets, SSO_SECRET: 'shared' }) as unknown as Parameters<typeof app.request>[2]

const login = (email: string) => ({
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ email, password: 'portal-pass-1234' }),
})

const errorText = async (res: Response) => {
  const body = (await res.json()) as Record<string, unknown>
  expect(Object.keys(body).sort(), '5xx の本文に error と code 以外の鍵がある（内部の情報を出さない）').toEqual(['code', 'error'])
  expect(typeof body.error).toBe('string')
  return body.error as string
}

describe('想定していない例外（まなびば。UC-017）', () => {
  // @covers REQ-258#portal-internal-fixed
  it('DB が壊れている呼び出しは 500 で、本文は固定の日本語の {error, code} だけ（例外の message も stack も出さない）', async () => {
    const res = await app.request('/api/login', login('portal-onerror@example.com'), env())
    expect(res.status, '想定していない例外が 500 になっていない').toBe(500)
    const text = await errorText(res)
    expect(text, 'error が空').not.toBe('')
    expect(text, 'error が日本語でない').toMatch(/[ぁ-んァ-ヶ一-龥]/)
    expect(text, '例外の message が本文に出ている').not.toContain(BOOM)
    expect(text, '例外の種類が本文に出ている').not.toContain('Error')
    expect(text, 'stack が本文に出ている').not.toMatch(/stack|\bat \S+|\.ts:\d+/i)
    expect(text, '固定の 1 文でない（改行がある）').not.toContain('\n')
  })

  // @covers REQ-258#same-text-regardless-of-input
  it('呼び出しの入力が違っても 5xx の文言は同じ（固定の文で、入力や内部の状態を映さない）', async () => {
    const first = await errorText(await app.request('/api/login', login('portal-onerror-a@example.com'), env()))
    const second = await errorText(await app.request('/api/login', login('portal-onerror-b@example.com'), env()))
    expect(second, '呼び出しごとに 5xx の文言が変わる（固定の文でない）').toBe(first)
  })

  // @covers REQ-260#health-without-store-portal
  it('DB を引かない /api/health は同じ env でも 200（500 になるのは例外が起きた呼び出しだけ）', async () => {
    const res = await app.request('/api/health', {}, env())
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ ok: true })
  })
})
