import { answerFrom, deviceWorld } from '../kit/tc'
import { defineHandler, type ExampleLine } from '../kit/protocol'

type LastTopic = { id: number; term: string; middle: string; middleNo: number }

const REMEMBERED: LastTopic = { id: 412, term: '公開鍵暗号方式', middle: '情報セキュリティ', middleNo: 11 }

const requested = (line: ExampleLine) => (line.request as { lastTopic: LastTopic }).lastTopic

export default defineHandler({
  uc: 'UC-005',
  operations: {
    saveLastTopic: async (line) => {
      const w = await deviceWorld()
      if (line.case === 'storageBlocked') w.blockWrites()
      return answerFrom(() => {
        w.api.setLastTopic(requested(line))
        return { lastTopic: w.api.getLastTopic() }
      })
    },
    readLastTopic: async (line) => {
      const w = await deviceWorld()
      if (line.case !== 'none') w.api.setLastTopic(REMEMBERED)
      if (line.case === 'unreadable') w.corrupt(REMEMBERED.term)
      return answerFrom(() => ({ lastTopic: w.api.getLastTopic() }))
    },
    clearLastTopic: async () => {
      const w = await deviceWorld()
      w.api.setLastTopic(REMEMBERED)
      return answerFrom(() => {
        w.api.clearLastTopic()
        return { lastTopic: w.api.getLastTopic() }
      })
    },
  },
})
