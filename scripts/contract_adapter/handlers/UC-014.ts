import { YUDAI } from '../kit/people'
import { portalWorld } from '../kit/portal'
import { defineHandler } from '../kit/protocol'

export default defineHandler({
  uc: 'UC-014',
  operations: {
    changeOwnPassword: async (line) => {
      const world = await portalWorld()
      await world.account({ ...YUDAI, grants: ['ip'] })
      return world.send(line, world.session(YUDAI.id))
    },
  },
})
