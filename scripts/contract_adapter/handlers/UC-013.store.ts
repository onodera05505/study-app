import { withFetch } from '../kit/outside'
import { answerFrom, deviceWorld, type DeviceWorld } from '../kit/tc'
import { defineHandler, type ExampleLine } from '../kit/protocol'

const TOKEN =
  'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiI0ZDJiOGExMCIsIm5hbWUiOiJ0YXJvIiwicm9sZSI6Ik1FTUJFUiIsImV4cCI6MTc5OTk5OTk5OX0.c2lnbmF0dXJlLXNhbXBsZQ'

async function expireSession(w: DeviceWorld): Promise<void> {
  w.api.setToken(TOKEN)
  const unauthorized = async () =>
    new Response(JSON.stringify({ error: '認証が必要です' }), { status: 401, headers: { 'Content-Type': 'application/json' } })
  await withFetch(unauthorized, () => w.api.api('/me').catch(() => undefined))
}

const requested = <T>(line: ExampleLine) => line.request as T

export default defineHandler({
  uc: 'UC-013',
  operations: {
    saveToken: async (line) => {
      const w = await deviceWorld()
      if (line.case === 'storageUnavailable') w.blockWrites()
      return answerFrom(() => {
        w.api.setToken(requested<{ token: string }>(line).token)
        return { token: w.api.getToken() }
      })
    },
    readToken: async (line) => {
      const w = await deviceWorld()
      if (line.case !== 'none') w.api.setToken(TOKEN)
      if (line.case === 'unreadable') w.blockReads()
      return answerFrom(() => ({ token: w.api.getToken() }))
    },
    clearToken: async () => {
      const w = await deviceWorld()
      w.api.setToken(TOKEN)
      return answerFrom(() => {
        w.api.clearToken()
        return { token: w.api.getToken() }
      })
    },
    markSessionExpired: async () => {
      const w = await deviceWorld()
      return answerFrom(async () => {
        await expireSession(w)
        return { expired: w.api.takeSessionExpired() }
      })
    },
    takeSessionExpired: async (line) => {
      const w = await deviceWorld()
      if (line.case === 'ok') await expireSession(w)
      return answerFrom(() => ({ expired: w.api.takeSessionExpired() }))
    },
  },
})
