import { sign, verify } from 'hono/jwt'

const ITERATIONS = 100_000
const PBKDF2_MAX = 100_000
const KEY_LENGTH = 32
const RECORD_RE = /^([1-9][0-9]*):((?:[0-9a-f]{2})+):([0-9a-f]+)$/

const encoder = new TextEncoder()

function toHex(buf: ArrayBuffer): string {
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('')
}

function fromHex(hex: string): Uint8Array<ArrayBuffer> {
  const out = new Uint8Array(new ArrayBuffer(hex.length / 2))
  for (let i = 0; i < out.length; i++) out[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16)
  return out
}

async function derive(
  password: string,
  salt: Uint8Array<ArrayBuffer>,
  iterations: number,
): Promise<string> {
  const key = await crypto.subtle.importKey('raw', encoder.encode(password), 'PBKDF2', false, [
    'deriveBits',
  ])
  const bits = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', salt, iterations, hash: 'SHA-256' },
    key,
    KEY_LENGTH * 8,
  )
  return toHex(bits)
}

export async function hashPassword(password: string): Promise<string> {
  const salt = new Uint8Array(new ArrayBuffer(16))
  crypto.getRandomValues(salt)
  const hash = await derive(password, salt, ITERATIONS)
  return `${ITERATIONS}:${toHex(salt.buffer)}:${hash}`
}

export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  if (typeof password !== 'string' || typeof stored !== 'string') return false
  const m = RECORD_RE.exec(stored)
  if (!m) return false
  const [, iterStr, saltHex, expected] = m
  const iterations = Number(iterStr)
  if (!Number.isSafeInteger(iterations) || iterations > PBKDF2_MAX) return false
  if (expected.length !== KEY_LENGTH * 2) return false
  let actual: string
  try {
    actual = await derive(password, fromHex(saltHex), iterations)
  } catch {
    return false
  }
  let diff = 0
  for (let i = 0; i < actual.length; i++) diff |= actual.charCodeAt(i) ^ expected.charCodeAt(i)
  return diff === 0
}

export const NOT_CONFIGURED = {
  status: 503,
  error: 'この配備はまだ設定が終わっていません。管理者に連絡してください',
} as const

export type TokenPayload = {
  sub: string
  name: string
  role: string
  exp: number
}

export const TOKEN_TTL_SEC = 60 * 60 * 24 * 14

export async function issueToken(
  secret: string,
  user: { id: string; name: string; role: string },
): Promise<string> {
  const payload: TokenPayload = {
    sub: user.id,
    name: user.name,
    role: user.role,
    exp: Math.floor(Date.now() / 1000) + TOKEN_TTL_SEC,
  }
  return sign(payload, secret, 'HS256')
}

export async function readToken(secret: string, token: string): Promise<TokenPayload | null> {
  try {
    return (await verify(token, secret, 'HS256')) as TokenPayload
  } catch {
    return null
  }
}
