import names from '../../shared/error-codes.json'

export type StorageUnavailable = Error & { readonly code: string }

export function touchStorage<T>(access: () => T): T {
  try {
    return access()
  } catch (cause) {
    const failure = new Error('端末の記憶が使えません', { cause }) as Error & { code: string }
    failure.code = names.STORAGE_UNAVAILABLE
    throw failure as StorageUnavailable
  }
}

export function withoutStorage<T>(operate: () => T, fallback: T): T {
  try {
    return operate()
  } catch (e) {
    if ((e as { code?: unknown } | null)?.code === names.STORAGE_UNAVAILABLE) return fallback
    throw e
  }
}
