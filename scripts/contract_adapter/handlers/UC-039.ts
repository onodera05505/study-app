import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import {
  LEARNINGS, ROOT, placeFakeSsoSecret, learningDb, portalDb, runTool, shadow39, sql, removeShadows, type Run, type Shadow39, type World,
} from '../../../tests/server/UC-039_fixture.local'
import { defineHandler, Unanswerable, type Answer, type ExampleLine, type Operation } from '../kit/protocol'
import { toolAnswer } from '../kit/tool'
import { startCounterparts } from '../../../tests/server/UC-039_counterparts'
import { hashPassword } from '../../../src/server/lib/auth'

type Request = Record<string, unknown>

const flag = (name: string) => `--${name.replace(/([a-z0-9])([A-Z])/g, '$1-$2').toLowerCase()}`
function argumentsOf(request: Request | null, positional: string[]): string[] {
  const body = request ?? {}
  const out: string[] = []
  for (const key of positional) {
    const v = body[key]
    if (Array.isArray(v)) out.push(...v.map(String))
    else if (v !== undefined && v !== null) out.push(String(v))
  }
  for (const [key, v] of Object.entries(body)) {
    if (positional.includes(key) || v === undefined || v === null || v === false) continue
    if (v === true) out.push(flag(key))
    else out.push(flag(key), String(v))
  }
  return out
}

const answer = (r: Run): Answer => {
  for (const line of r.out.split('\n').reverse()) {
    try {
      const code = (JSON.parse(line) as { error?: { code?: unknown } })?.error?.code
      if (typeof code === 'string' && code !== '') return { error: code }
    } catch {
    }
  }
  return toolAnswer({ code: r.code, stdout: r.out, stderr: r.out }, (run) => ({ exitCode: run.code }))
}

const FINISH_STEPS = [
  'build_target_dataset.py', 'build_seed.py', 'check_seed.py', 'd1_migrations.sh', 'seed_remote.sh', 'deploy-pages.sh',
  'align_app_settings.sh', 'verify_seed_remote.py', 'extract_user_data.py', 'backup_d1.sh', 'check_render.sh', 'check_d1_rounds.sh',
]
const SCHEMA = () =>
  readdirSync(join(ROOT, 'migrations'))
    .filter((n) => n.endsWith('.sql'))
    .sort()
    .map((n) => readFileSync(join(ROOT, 'migrations', n), 'utf8').replace(/-->\s*statement-breakpoint/g, ''))
    .join('\n')
const SEED_IP = [
  `INSERT INTO syllabus_items (id, name, field, major_no, major, middle_no, middle) VALUES (1, '項目', '分野', 1, '大', 1, '中');`,
  `INSERT INTO topics (id, term, syllabus_item_id) VALUES (1, '論点一', 1);`,
].join('\n')

type Plan = {
  script: string
  positional: string[]
  shadow?: Parameters<typeof shadow39>[1]
  world?: World
  prepare?: (s: Shadow39, request: Request | null) => void
}

const PLANS: Record<string, Plan> = {
  bootstrapPersonal: { script: 'bootstrap_personal.sh', positional: ['learnings'] },
  finishRemote: { script: 'finish_remote.sh', positional: ['learning'], shadow: { wrap: Object.fromEntries(FINISH_STEPS.map((f) => [f, 0])) } },
  alignAppSettings: {
    script: 'align_app_settings.sh',
    positional: ['learning'],
    prepare: (s, req) => {
      const side = req?.local === true ? 'local' : 'remote'
      sql(learningDb(s, side, String(req?.learning)), "INSERT INTO app_settings (id, mock_size, mock_time_limit_sec) VALUES ('default', 1, 1);")
    },
  },
  backupD1: { script: 'backup_d1.sh', positional: ['learning'], world: { modes: { backup_d1: 'real' } } },
  d1Migrations: { script: 'd1_migrations.sh', positional: ['learning', 'mode'], world: { modes: { backup_d1: 'real' } } },
  extractUserData: {
    script: 'extract_user_data.py',
    positional: ['backup'],
    shadow: { seeds: { ip: SEED_IP } },
    prepare: (s, req) => {
      s.write(
        String(req?.backup),
        [
          'PRAGMA defer_foreign_keys=TRUE;',
          SCHEMA(),
          `INSERT INTO "syllabus_items" ("id","name","field","major_no","major","middle_no","middle") VALUES(1,'項目','分野',1,'大',1,'中');`,
          `INSERT INTO "topics" ("id","term","syllabus_item_id") VALUES(1,'論点一',1);`,
          `INSERT INTO "users" ("id","email","name","password_hash") VALUES('u1','u1@example.invalid','利用者一','x');`,
          `INSERT INTO "progress" ("user_id","topic_id","status") VALUES('u1',1,2);`,
        ].join('\n'),
      )
    },
  },
  portalMigrateAccounts: {
    script: 'portal_migrate_accounts.py',
    positional: [],
    prepare: (s, req) => {
      const side = req?.local === true ? 'local' : 'remote'
      for (const k of LEARNINGS) learningDb(s, side, k)
      portalDb(s, side)
    },
  },
  buildPortal: { script: 'build_portal.py', positional: [] },
  setSsoSecret: { script: 'set_sso_secret.sh', positional: [], prepare: (s) => placeFakeSsoSecret(s) },
  targets: { script: 'targets.py', positional: ['what', 'key'] },
}

function operation(name: string): Operation {
  return async (line: ExampleLine) => {
    if (line.case !== 'ok') throw new Unanswerable(`UC-039 ${line.operation} の例 ${line.case} の前提を知らない`)
    const plan = PLANS[name]
    const s = shadow39(`adapter-${name}`, plan.shadow ?? {})
    try {
      plan.prepare?.(s, line.request)
      return answer(await runTool(s, plan.script, argumentsOf(line.request, plan.positional), plan.world ?? {}))
    } finally {
      await removeShadows()
    }
  }
}

const checkSsoProdSmoke: Operation = async (line: ExampleLine) => {
  if (!['ok', 'locationMissing', 'wrongAccount'].includes(line.case)) throw new Unanswerable(`UC-039 checkSsoProdSmoke の例 ${line.case} の前提を知らない`)
  const s = shadow39('adapter-smoke')
  try {
    const args = argumentsOf(line.request, ['learning'])
    if (line.case === 'locationMissing') return answer(await runTool(s, 'check_sso_prod_smoke.py', args, { applySeed: true }))
    const key = String(line.request?.learning ?? 'mkt')
    sql(learningDb(s, 'local', key), `INSERT INTO users (id, email, name, password_hash) VALUES ('ac', 'apicheck@example.com', 'ac', '${await hashPassword('apicheck-pass-1234')}');`)
    const c = await startCounterparts(s, key)
    try {
      const world: World = line.case === 'wrongAccount' ? { applySeed: true, whoami: 'other' } : { applySeed: true }
      return answer(await runTool(s, 'check_sso_prod_smoke.py', args, world, c.env))
    } finally {
      await c.close()
    }
  } finally {
    await removeShadows()
  }
}

export default defineHandler({
  uc: 'UC-039',
  ownProcess: true,
  operations: {
    ...Object.fromEntries(Object.keys(PLANS).map((name) => [name, operation(name)])),
    checkSsoProdSmoke,
  },
})
