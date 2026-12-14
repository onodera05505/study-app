type Stamp = string | null

let initialP: Promise<Stamp> | null = null
let initialStamp: Stamp = null

async function fetchStamp(): Promise<Stamp> {
  try {
    const res = await fetch('/version.json', { cache: 'no-store' })
    if (!res.ok) return null
    const data = (await res.json()) as { build?: unknown; at?: unknown } | null
    if (!data || typeof data.build !== 'string' || data.build.length === 0) return null
    if (data.at === undefined) return JSON.stringify([data.build, null])
    if (typeof data.at !== 'string' || data.at.length === 0) return null
    return JSON.stringify([data.build, data.at])
  } catch {
    return null
  }
}

export function rememberBuild(): Promise<Stamp> {
  if (!initialP) {
    initialP = fetchStamp().then((s) => {
      if (initialStamp === null) initialStamp = s
      return initialStamp
    })
  }
  return initialP
}

export async function checkForUpdate(): Promise<boolean> {
  await rememberBuild()
  const now = await fetchStamp()
  if (now === null) return false
  if (initialStamp === null) {
    initialStamp = now
    initialP = Promise.resolve(now)
    return false
  }
  return now !== initialStamp
}

export const CHECK_INTERVAL_MS = 5 * 60 * 1000
