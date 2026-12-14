import { api } from './api'

export type DiscardResult = 'discarded' | 'declined' | { error: string }

export async function discardCurrentSession(answered: number): Promise<DiscardResult> {
  if (!window.confirm(`回答済み ${answered} 問ごと破棄します。よろしいですか？`)) return 'declined'
  try {
    await api('/sessions/current', { method: 'DELETE' })
    return 'discarded'
  } catch (e: any) {
    return { error: e.message }
  }
}
