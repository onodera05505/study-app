import { join } from 'node:path'
import { defineHandler, Unanswerable, type ExampleLine, type Operation } from '../kit/protocol'
import { argsOf } from '../kit/td'
import { toolAnswer } from '../kit/tool'
import { withFetch } from '../kit/outside'
import {
  fencedEnv,
  INSPECTOR_OF,
  localFetch,
  separateInspector,
  PORTS_OF,
  removeShadow,
  rewriteAnswers,
  runTool,
  startAuditDeployment,
  startSsoPair,
  toolShadow,
  withPorts,
  type Shadow,
  type ToolRun,
} from '../../../tests/server/UC-036_fixture.local'

const answer = (r: ToolRun) => {
  if (r.timedOut) throw new Unanswerable(`道具が時間内に終わらない: ${r.out.slice(-300)}`)
  return toolAnswer({ code: r.status ?? 1, stdout: r.stdout, stderr: r.stderr }, (x) => ({ exitCode: x.code }))
}

const FETCH_LOCK = 1

type Prepare = (shadow: Shadow) => Promise<() => Promise<void>>

const EMPTY_TOPIC_LIST = [{ path: '^/api/topics$', body: '' }]

const tool =
  (
    ports: readonly number[],
    command: (shadow: Shadow, line: ExampleLine) => string[],
    options: { prepare?: Prepare; cases?: Record<string, Prepare>; fenced?: boolean; localOnly?: boolean; inspector?: number } = {},
  ): Operation =>
  async (line: ExampleLine) => {
    const prepare = line.case === 'ok' ? options.prepare : options.cases?.[line.case]
    if (line.case !== 'ok' && !prepare) throw new Unanswerable(`UC-036 ${line.operation} の例 ${line.case} の前提を知らない`)
    const locks = options.localOnly ? [...ports, FETCH_LOCK] : ports
    return withPorts(async () => {
      const shadow = toolShadow()
      if (options.inspector !== undefined) separateInspector(shadow, options.inspector)
      try {
        let release: () => Promise<void> = async () => {}
        try {
          if (prepare) release = await prepare(shadow)
        } catch (e) {
          throw new Unanswerable(`UC-036 ${line.operation}.${line.case} の前提を作れない: ${String((e as Error).message ?? e).slice(0, 600)}`)
        }
        try {
          const run = () =>
            runTool(shadow, command(shadow, line), {
              timeoutMs: 900_000,
              env: options.fenced ? fencedEnv(shadow) : undefined,
              ports,
            })
          return answer(options.localOnly ? await withFetch(localFetch as typeof fetch, run) : await run())
        } finally {
          await release()
        }
      } finally {
        await removeShadow(shadow)
      }
    }, locks)
  }

export default defineHandler({
  uc: 'UC-036',
  parallel: true,
  operations: {
    checkApi: tool(PORTS_OF.checkApi, (_, line) => ['bash', 'scripts/check_api.sh', ...argsOf(line.request, { positional: ['learning'] })], {
      inspector: INSPECTOR_OF.checkApi,
    }),
    checkPortalApi: tool(PORTS_OF.checkPortalApi, (_, line) => ['bash', 'scripts/check_portal_api.sh', ...argsOf(line.request)], {
      inspector: INSPECTOR_OF.checkPortalApi,
    }),
    auditFixtures: tool(PORTS_OF.auditFixtures, (_, line) => ['node', 'scripts/audit_fixtures.mjs', ...argsOf(line.request)], {
      prepare: (shadow) => startAuditDeployment(shadow),
      cases: { unreadableAnswer: (shadow) => startAuditDeployment(shadow, 'ip', 8787, { rules: EMPTY_TOPIC_LIST }) },
      localOnly: true,
    }),
    auditScreens: tool(
      PORTS_OF.auditScreens,
      (shadow, line) => [
        'bash',
        'scripts/audit_screens.sh',
        ...argsOf(
          {
            ...(line.request ?? {}),
            out: line.request?.out ?? join(shadow.root, 'screens'),
          },
          { positional: ['learning'] },
        ),
      ],
      {
        inspector: INSPECTOR_OF.auditScreens,
        cases: {
          unreadableAnswer: async (shadow) => {
            rewriteAnswers(shadow, EMPTY_TOPIC_LIST)
            return async () => {}
          },
        },
      },
    ),
    checkSsoFlow: tool(PORTS_OF.checkSsoFlow, (_, line) => ['python3', 'scripts/check_sso_flow.py', ...argsOf(line.request)], {
      prepare: async () => {
        const pair = await startSsoPair()
        return pair.close
      },
      fenced: true,
      localOnly: true,
    }),
  },
})
