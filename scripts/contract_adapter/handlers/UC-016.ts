import { rmSync } from 'node:fs'
import { join } from 'node:path'
import { OTHER_ACCOUNT, type Shadow, type World } from '../../../tests/server/UC-032_fixture.local'
import { pathToFileURL } from 'node:url'
import { REPO_ROOT } from '../kit/tool'
import { withFetch } from '../kit/outside'
import { defineHandler, Unanswerable, type Operation } from '../kit/protocol'
import { argsOf, unknownCase } from '../kit/td'
import { runDeployProcedure } from './UC-032'

type Shelf = { kind: 'stamp'; body: unknown } | { kind: 'unreachable' }

const PREMISE: Record<string, Shelf> = {
  ok: { kind: 'stamp', body: { build: 'c1ffde6', at: '2026-10-01T04:12:30Z' } },
  noStamp: { kind: 'stamp', body: { note: '版の印の形を持たない中身' } },
  unreachable: { kind: 'unreachable' },
}
const PROBE: Shelf = { kind: 'stamp', body: { build: 'contract-adapter-probe', at: '2026-10-02T00:00:00Z' } }

let windows = 0

const withoutPinnedTool = (s: Shadow) => {
  rmSync(join(s.root, 'node_modules', 'wrangler'), { recursive: true, force: true })
  for (const name of ['wrangler', 'wrangler2']) rmSync(join(s.root, 'node_modules', '.bin', name), { force: true })
}

const DEPLOY_PORTAL_PREMISE: Record<string, { world: World; pinned: boolean }> = {
  ok: { world: {}, pinned: true },
  pinnedToolMissing: { world: { accountEnv: null }, pinned: false },
  envAccountDiffersWithoutPinnedTool: { world: { accountEnv: OTHER_ACCOUNT }, pinned: false },
}

const fetchVersionStamp: Operation = async (line) => {
  const premise = PREMISE[line.case]
  if (!premise) throw new Unanswerable(`${line.case}: 前提の配信物を決められない例の名前`)
  let shelf: Shelf = premise
  const requests: string[] = []
  const fake = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const request = new Request(new URL(String(input instanceof Request ? input.url : input), 'https://learning.invalid/'), init)
    requests.push(`${request.method} ${new URL(request.url).pathname}`)
    if (shelf.kind === 'unreachable') throw new TypeError('配信物に届かない（前提）')
    return new Response(JSON.stringify(shelf.body), { status: 200, headers: { 'Content-Type': 'application/json' } })
  }) as typeof globalThis.fetch

  const url = pathToFileURL(join(REPO_ROOT, 'src/client/lib/version.ts')).href
  const version = (await import(`${url}?window=${++windows}`)) as { rememberBuild: () => Promise<unknown>; checkForUpdate: () => Promise<boolean> }

  return withFetch(fake, async () => {
    await version.rememberBuild()
    shelf = PROBE
    const differsFromProbe = await version.checkForUpdate()
    let stamp: { build: string } | null = null
    if (differsFromProbe) {
      shelf = premise
      const differsFromPremise = await version.checkForUpdate()
      if (premise.kind !== 'stamp' || differsFromPremise) throw new Unanswerable('覚えた印の build を入口のふるまいから読めない')
      stamp = { build: (premise.body as { build: string }).build }
    }
    const wrong = requests.filter((r) => r !== 'GET /version.json')
    if (wrong.length > 0) throw new Unanswerable(`契約の wire と違う要求: ${wrong.join(', ')}`)
    return { response: { versionStamp: stamp } }
  })
}

export default defineHandler({
  uc: 'UC-016',
  ownProcess: true,
  operations: {
    fetchVersionStamp,
    deployPortal: (line) => {
      const premise = DEPLOY_PORTAL_PREMISE[line.case]
      if (!premise) unknownCase(line)
      return runDeployProcedure('deploy_portal.sh', argsOf(line.request), {}, premise.world, premise.pinned ? undefined : withoutPinnedTool)
    },
  },
})
