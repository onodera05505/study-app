import { learningWorld } from '../kit/learning'
import { portalWorld } from '../kit/portal'
import { defineHandler } from '../kit/protocol'

export default defineHandler({
  uc: 'UC-017',
  operations: {
    getHealth: async (line) => {
      const fromLearning = await (await learningWorld()).send(line, null)
      if ('error' in fromLearning) return fromLearning
      const fromPortal = await (await portalWorld()).send(line, null)
      if ('error' in fromPortal) return fromPortal
      return fromLearning
    },
  },
})
