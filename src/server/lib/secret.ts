import type { Bindings } from './db'

export function getSecret(env: Bindings): string | null {
  return env.JWT_SECRET ?? null
}
