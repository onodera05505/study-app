import { drizzle } from 'drizzle-orm/d1'
import * as schema from '../db/schema'

export type Bindings = {
  DB: D1Database
  ASSETS: Fetcher
  JWT_SECRET?: string
  SSO_PORTAL_URL?: string
  SSO_SECRET?: string
  APP_NAME?: string
  EXAM?: string
}

export type Variables = {
  user: { id: string; name: string; role: string }
}

export function getDb(env: Bindings) {
  return drizzle(env.DB, { schema })
}

export type Db = ReturnType<typeof getDb>

export { schema }
