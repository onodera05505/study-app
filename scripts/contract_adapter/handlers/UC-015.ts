import {
  deploymentUrl,
  projectOf,
  runProdCheck,
  type CheckProblem,
  type FakeAccount,
  type FakeHttpRule,
  type HttpCall,
  type ProdCheckRun,
} from '../kit/tc'
import { defineHandler, Unanswerable, type Answer, type ExampleLine, type Operation } from '../kit/protocol'
import { toolAnswer } from '../kit/tool'

const WATCH = 'cnv'
const UNREACHABLE = 7
const OTHER_ACCOUNT = '00000000000000000000000000000000'

const HEADER_MISSING: Record<string, string> = {
  'content-security-policy': "default-src 'self'",
  'x-content-type-options': 'nosniff',
}

type Premise = {
  rule: Omit<FakeHttpRule, 'url'> & { path: string }
  problemValue?: boolean
}

const request = (line: ExampleLine) => line.request as { deployment: string; path?: string; route?: string }

const normalize = (url: string) => url.split('?')[0].replace(/\/+$/, '')

function itemsOf(problems: CheckProblem[], line: ExampleLine): CheckProblem[] {
  const r = request(line)
  return problems.filter(
    (p) =>
      p.operation === line.operation &&
      p.deployment === r.deployment &&
      (r.path === undefined || p.path === r.path) &&
      (r.route === undefined || p.route === r.route),
  )
}

async function runWatched(rules: FakeHttpRule[], account: FakeAccount = {}): Promise<ProdCheckRun> {
  return runProdCheck([{ url: `${await deploymentUrl(WATCH)}/api/health`, exit: UNREACHABLE }, ...rules], account)
}

async function runWithWatch(rules: FakeHttpRule[], account: FakeAccount = {}): Promise<ProdCheckRun & { problems: CheckProblem[] }> {
  return checkWatched(await runWatched(rules, account))
}

function checkWatched(run: ProdCheckRun): ProdCheckRun & { problems: CheckProblem[] } {
  if (run.problems === null) throw new Unanswerable(`機械向けの 1 行が無い（終了の状態 ${run.code}、出力の末尾: ${run.stdoutTail.slice(0, 200)}）`)
  if (!run.problems.some((p) => p.deployment === WATCH)) throw new Unanswerable('見張りの配備の届かない死活確認が問題に挙がっていない')
  return { ...run, problems: run.problems }
}

function expectItems(items: CheckProblem[], problemValue: boolean | undefined): void {
  if (problemValue && items.length === 0) throw new Unanswerable('前提の答えの値の問題を道具が挙げていない（受け取った答えを読めない）')
  if (!problemValue && items.length > 0) throw new Unanswerable(`前提の答えに問題の無い項目を、道具が名前の無い問題として挙げた: ${JSON.stringify(items)}`)
}

async function answerHttp(
  line: ExampleLine,
  premise: Premise,
  read: (call: HttpCall) => Record<string, unknown>,
  options: { unnamedStopAnswers?: boolean } = {},
): Promise<Answer> {
  const r = request(line)
  const method = premise.rule.method ?? 'GET'
  const url = normalize(`${await deploymentUrl(r.deployment)}${premise.rule.path}`)
  const raw = await runWatched([{ ...premise.rule, url }])
  const sentRaw = raw.calls.filter((c): c is HttpCall => c.kind === 'http' && c.method === method && c.url === url)
  if (options.unnamedStopAnswers && raw.code !== 0 && (raw.problems === null || sentRaw.length === 0)) return toolAnswer(raw.run, () => ({}))
  const run = checkWatched(raw)
  const sent = sentRaw
  if (sent.length === 0) throw new Unanswerable(`道具が ${method} ${url} を送っていない（実装が応えなかった）`)
  const items = itemsOf(run.problems, line)
  const named = items.find((p) => typeof p.code === 'string' && p.code !== '')
  if (named) return { error: named.code! }
  expectItems(items, premise.problemValue)
  const call = sent[0]
  return { response: call.exit === 0 ? read(call) : {} }
}

const bodyOf = (call: HttpCall): Record<string, unknown> => {
  try {
    const value = JSON.parse(call.body) as unknown
    return value !== null && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : {}
  } catch {
    return {}
  }
}

const checkDeploymentHealth: Operation = async (line) => {
  const rule = line.case === 'noAnswer' ? { path: '/api/health', exit: UNREACHABLE } : { path: '/api/health', status: 200 }
  return answerHttp(line, { rule }, bodyOf)
}

const readDeploymentHealthHeaders: Operation = async (line) => {
  const headers = (call: HttpCall) => ({ headers: call.headers })
  if (line.case === 'noAnswer') return answerHttp(line, { rule: { path: '/api/health', exit: UNREACHABLE } }, headers)
  if (line.case === 'headerMissing') return answerHttp(line, { rule: { path: '/api/health', headers: HEADER_MISSING }, problemValue: true }, headers)
  return answerHttp(line, { rule: { path: '/api/health' } }, headers)
}

const openDeploymentEntry: Operation = async (line) => {
  const path = String(request(line).path)
  const status = (call: HttpCall) => ({ status: call.status })
  if (line.case === 'notOpenable') return answerHttp(line, { rule: { path, status: 404 } }, status, { unnamedStopAnswers: true })
  return answerHttp(line, { rule: { path, status: 200 } }, status, { unnamedStopAnswers: true })
}

const probeRetiredPasswordRoute: Operation = async (line) => {
  const path = `/api/auth/${String(request(line).route)}`
  const status = (call: HttpCall) => ({ status: call.status })
  if (line.case === 'noAnswer') return answerHttp(line, { rule: { method: 'POST', path, exit: UNREACHABLE } }, status)
  const code = line.case === 'registerOpen' ? 400 : 404
  return answerHttp(line, { rule: { method: 'POST', path, status: code }, problemValue: code !== 404 }, status)
}

function accountPremise(line: ExampleLine): { account: FakeAccount; problemValue?: boolean } {
  const { deployment } = request(line)
  switch (line.case) {
    case 'noSecretsConfigured':
      return { account: { projects: { [deployment]: { names: [] } } }, problemValue: true }
    case 'wrongAccount':
      return { account: { accountId: OTHER_ACCOUNT, listExit: 1 } }
    case 'listUnavailable':
      return { account: { projects: { [deployment]: { exit: 1 } } } }
    case 'notLoggedIn':
      return { account: { loggedIn: false, listExit: 1 } }
    default:
      return { account: {} }
  }
}

const listDeploymentSecretNames: Operation = async (line) => {
  const project = await projectOf(request(line).deployment)
  const premise = accountPremise(line)
  const run = await runWithWatch([], premise.account)
  const asked = run.calls.filter((c) => c.kind === 'wrangler' && (c.command === 'whoami' || c.project === project))
  if (asked.length === 0) throw new Unanswerable(`道具が配備先のアカウントに何も送っていない（${project} の一覧もアカウントの確認も無い）`)
  const items = itemsOf(run.problems, line)
  const named = items.find((p) => typeof p.code === 'string' && p.code !== '')
  if (named) return { error: named.code! }
  const list = run.calls.find((c) => c.kind === 'wrangler' && c.command === 'pages secret list' && c.project === project)
  if (!list || list.kind !== 'wrangler') throw new Unanswerable(`道具が ${project} の秘密の名前の一覧を取りに行っていない（実装が応えなかった）`)
  expectItems(items, premise.problemValue)
  return { response: list.exit === 0 ? { names: list.names } : {} }
}

const checkSsoProd: Operation = async (line) => {
  let rules: FakeHttpRule[] = []
  let account: FakeAccount = {}
  switch (line.case) {
    case 'ok':
      break
    case 'healthUnreachable':
      rules = [{ url: `${await deploymentUrl('ip')}/api/health`, exit: UNREACHABLE }]
      break
    case 'wrongAccount':
      account = { accountId: OTHER_ACCOUNT, listExit: 1 }
      break
    default:
      throw new Unanswerable(`UC-015 checkSsoProd の例 ${line.case} の前提を知らない`)
  }
  const run = await runProdCheck(rules, account)
  const named = run.problems?.find((p) => typeof p.code === 'string' && p.code !== '')
  if (named) return { error: named.code! }
  return { response: { exitCode: run.code } }
}

export default defineHandler({
  uc: 'UC-015',
  parallel: true,
  operations: { checkDeploymentHealth, readDeploymentHealthHeaders, openDeploymentEntry, probeRetiredPasswordRoute, listDeploymentSecretNames, checkSsoProd },
})
