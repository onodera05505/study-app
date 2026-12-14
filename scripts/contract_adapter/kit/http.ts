import { Unanswerable, type Answer, type ExampleLine } from './protocol'

export type Pieces = { path: string; init: RequestInit }

export type PieceOptions = {
  headers?: Record<string, string>
  omit?: string[]
  rawBody?: string
}

export function pieces(line: ExampleLine, options: PieceOptions = {}): Pieces {
  if (!line.wire) throw new Unanswerable(`${line.uc} ${line.operation}: 契約に wire が無い`)
  const rest: Record<string, unknown> = { ...(line.request ?? {}) }
  for (const key of ['authorization', ...(options.omit ?? [])]) delete rest[key]
  let path = line.wire.path.replace(/\{(\w+)\}/g, (_, name: string) => {
    const value = rest[name]
    delete rest[name]
    return encodeURIComponent(String(value))
  })
  const method = line.wire.method.toUpperCase()
  const headers: Record<string, string> = { ...(options.headers ?? {}) }
  const init: RequestInit = { method, headers }
  if (method === 'GET' || method === 'DELETE') {
    const query = new URLSearchParams()
    for (const [key, value] of Object.entries(rest)) query.set(key, String(value))
    if ([...query.keys()].length > 0) path += `?${query}`
  } else {
    headers['Content-Type'] = 'application/json'
    init.body = options.rawBody ?? JSON.stringify(rest)
  }
  return { path, init }
}

export function withoutIdentity(line: ExampleLine): boolean {
  if (line.request && 'authorization' in line.request) return line.request.authorization === ''
  return /^(unauthenticated|noToken|noSession)/.test(line.case)
}

export async function answerOf(res: Response, line: ExampleLine): Promise<Answer> {
  const header = res.headers.get('X-Error-Code')
  if (header) return { error: header }
  const text = await res.text()
  if (line.wire && res.status === line.wire.success) {
    if (res.status >= 300 && res.status < 400) return { response: { location: res.headers.get('Location') } }
    try {
      return { response: JSON.parse(text) as Record<string, unknown> }
    } catch {
      process.stderr.write(`  成功の状態 ${res.status} の本文が JSON でない: ${text.slice(0, 120)}\n`)
      return { response: { unreadableBody: { status: res.status, body: text.slice(0, 200) } } }
    }
  }
  let code: unknown
  try {
    code = (JSON.parse(text) as { code?: unknown }).code
  } catch {
    code = undefined
  }
  if (typeof code === 'string' && code.length > 0) return { error: code }
  process.stderr.write(`  名前を出さずに断った（状態 ${res.status}）: ${text.slice(0, 120)}\n`)
  return { response: { unnamedRefusal: { status: res.status } } }
}
