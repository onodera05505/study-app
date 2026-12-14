export type ExampleLine = {
  id: number
  uc: string
  operation: string
  transport: string
  direction: 'inbound' | 'outbound'
  owned: boolean
  auth: string
  wire: { method: string; path: string; success: number } | null
  entry: string | null
  request: Record<string, unknown> | null
  case: string
}

export type Answer = { response: Record<string, unknown> } | { error: string }

export type Operation = (line: ExampleLine) => Promise<Answer>

export type Handler = {
  uc: string
  parallel?: boolean
  ownProcess?: boolean
  operations: Record<string, Operation>
  parallelOperations?: Set<string>
}

export class Unanswerable extends Error {}

export function defineHandler(handler: Handler): Handler {
  return handler
}
