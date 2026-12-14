type FetchFn = typeof globalThis.fetch

const attempts: string[] = []
let current: FetchFn | null = null

export function sealOutside(): void {
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    if (current) return current(input, init)
    const url = input instanceof Request ? input.url : String(input)
    attempts.push(url)
    throw new TypeError(`契約の実例の確かめでは外へ出ない（塞いだ口への要求: ${url}）`)
  }) as FetchFn
}

export function blockedAttempts(): string[] {
  return [...attempts]
}

export async function withFetch<T>(fake: FetchFn, body: () => Promise<T>): Promise<T> {
  current = fake
  try {
    return await body()
  } finally {
    current = null
  }
}

export async function withClock<T>(ms: number, body: () => Promise<T>): Promise<T> {
  const RealDate = Date
  class FixedDate extends RealDate {
    constructor(...args: unknown[]) {
      if (args.length === 0) super(ms)
      else super(...(args as [number]))
    }
    static now() {
      return ms
    }
  }
  globalThis.Date = FixedDate as DateConstructor
  try {
    return await body()
  } finally {
    globalThis.Date = RealDate
  }
}

export async function withUuids<T>(ids: string[], body: () => Promise<T>): Promise<T> {
  const real = crypto.randomUUID.bind(crypto)
  const queue = [...ids]
  Object.defineProperty(crypto, 'randomUUID', {
    configurable: true,
    writable: true,
    value: () => (queue.length > 0 ? queue.shift()! : real()),
  })
  try {
    return await body()
  } finally {
    Object.defineProperty(crypto, 'randomUUID', { configurable: true, writable: true, value: real })
  }
}
