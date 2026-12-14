import { withUuids } from '../kit/outside'
import { HANAKO, JIRO, YUDAI } from '../kit/people'
import { portalWorld, type PortalWorld } from '../kit/portal'
import { defineHandler, type ExampleLine, type Operation } from '../kit/protocol'

async function premise(line: ExampleLine): Promise<{ world: PortalWorld; caller: string | null }> {
  const world = await portalWorld()
  await world.account({ ...YUDAI, role: 'ADMIN', grants: ['ap', 'ip'], createdAt: 1758000000 })
  const creating = line.operation === 'createAccount' && line.case === 'ok'
  if (!creating) await world.account({ ...HANAKO, role: 'MEMBER', grants: ['ip'], createdAt: 1758600000 })
  if (line.case.startsWith('lastAdmin')) {
    await world.account({ ...JIRO, role: 'ADMIN', grants: ['ip'], createdAt: 1758300000 })
    const jiro = world.session(JIRO.id)
    world.beforeFirstWrite(() =>
      world.other(`/api/admin/accounts/${YUDAI.id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', ...world.cookie(jiro) },
        body: JSON.stringify({ role: 'MEMBER' }),
      }),
    )
  }
  const member = line.case === 'notAdmin' || line.case === 'forbiddenBeforeInvalid'
  return { world, caller: world.session(member ? HANAKO.id : YUDAI.id) }
}

const run: Operation = async (line) => {
  const { world, caller } = await premise(line)
  if (line.operation === 'createAccount' && line.case === 'ok') return withUuids([HANAKO.id], () => world.send(line, caller))
  return world.send(line, caller)
}

export default defineHandler({
  uc: 'UC-011',
  operations: {
    listAccounts: run,
    createAccount: run,
    updateAccount: run,
    resetAccountPassword: run,
    deleteAccount: run,
  },
})
