import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { Unanswerable, type Answer } from './protocol'
import { REPO_ROOT, runTool } from './tool'

export type PyResult = { value: unknown } | { code: string }

export type PyEntry = { file: string; func: string }

const GOALS = join(REPO_ROOT, 'docs', 'goals')
const LIB = 'scripts/lib'
const ENTRY_NAMES = join(REPO_ROOT, 'scripts', 'entry_names.json')
const TOOL_SUFFIXES = ['.py', '.sh', '.ts']

export function snakeCase(operation: string): string {
  return operation.replace(/([a-z0-9])([A-Z])/g, '$1_$2').replace(/([A-Z])([A-Z][a-z])/g, '$1_$2').toLowerCase()
}

function contractPath(uc: string): string {
  for (const goal of readdirSync(GOALS)) {
    const dir = join(GOALS, goal)
    if (!goal.startsWith('GOAL-')) continue
    for (const name of readdirSync(dir)) {
      if (name === uc || name.startsWith(`${uc}-`)) {
        const path = join(dir, name, 'contract.yaml')
        if (existsSync(path)) return path
      }
    }
  }
  throw new Unanswerable(`${uc} の契約（docs/goals/*/${uc}-*/contract.yaml）が無い`)
}

function inboundOperations(uc: string): string[] {
  const lines = readFileSync(contractPath(uc), 'utf8').split('\n')
  const found: string[] = []
  let inOperations = false
  let current: string | null = null
  for (const line of lines) {
    if (/^\S/.test(line)) {
      inOperations = /^operations:\s*$/.test(line)
      current = null
      continue
    }
    if (!inOperations) continue
    const op = /^ {2}([A-Za-z][A-Za-z0-9]*):\s*$/.exec(line)
    if (op) {
      current = op[1]
      continue
    }
    if (current && /^ {4}direction:\s*inbound\s*$/.test(line)) found.push(current)
  }
  return found
}

let entryNames: Map<string, string> | null = null

function entryFileOf(operation: string): string | null {
  if (!entryNames) {
    entryNames = new Map()
    const table = JSON.parse(readFileSync(ENTRY_NAMES, 'utf8')) as Record<string, string[]>
    for (const [file, operations] of Object.entries(table)) for (const name of operations) entryNames.set(name, `scripts/${file}`)
  }
  const named = entryNames.get(operation)
  if (named) return named
  for (const suffix of TOOL_SUFFIXES) {
    const file = `scripts/${snakeCase(operation)}${suffix}`
    if (existsSync(join(REPO_ROOT, file))) return file
  }
  return null
}

function definesTopLevel(file: string, func: string): boolean {
  return new RegExp(`^(?:async\\s+)?def\\s+${func}\\s*\\(`, 'm').test(readFileSync(join(REPO_ROOT, file), 'utf8'))
}

const entries = new Map<string, PyEntry>()

export function pythonEntry(uc: string, operation: string): PyEntry {
  const key = `${uc}#${operation}`
  const known = entries.get(key)
  if (known) return known
  const func = snakeCase(operation)
  const toolFiles = [...new Set(inboundOperations(uc).map(entryFileOf).filter((f): f is string => f !== null && f.endsWith('.py')))].sort()
  let places = toolFiles
  let hits = toolFiles.filter((file) => definesTopLevel(file, func))
  if (hits.length === 0) {
    places = readdirSync(join(REPO_ROOT, LIB))
      .filter((name) => name.endsWith('.py'))
      .sort()
      .map((name) => `${LIB}/${name}`)
    hits = places.filter((file) => definesTopLevel(file, func))
    if (hits.length === 0) {
      throw new Unanswerable(
        `${key} の関数 ${func} が、${uc} の道具のファイル（${toolFiles.join(', ') || '無し'}）にも ${LIB}/ の Python のファイルにも最上位に無い`,
      )
    }
  }
  if (hits.length !== 1) {
    throw new Unanswerable(`${key} の関数 ${func} が、探した置き場（${places.join(', ')}）の ${hits.length} 個のファイルの最上位にある（1 個であること）: ${hits.join(', ')}`)
  }
  const entry = { file: hits[0], func }
  entries.set(key, entry)
  return entry
}

const DRIVER = String.raw`
import importlib.util, json, os, sys, traceback
path, name, mark = sys.argv[1], sys.argv[2], sys.argv[3]
raw = sys.stdin.read()
request = json.loads(raw) if raw.strip() else None
real = sys.stdout
sys.stdout = sys.stderr
answer = lambda obj: (real.write("\n" + mark + json.dumps(obj, ensure_ascii=False) + "\n"), real.flush())
try:
    sys.path.insert(0, os.path.dirname(path))
    module_name = os.path.splitext(os.path.basename(path))[0]
    spec = importlib.util.spec_from_file_location(module_name, path)
    module = importlib.util.module_from_spec(spec)
    sys.modules[module_name] = module
    spec.loader.exec_module(module)
except BaseException:
    answer({"bridge": "読み込めない: " + traceback.format_exc(limit=3)[-400:]})
    sys.exit(0)
fn = getattr(module, name, None)
if not callable(fn):
    answer({"bridge": "関数 " + name + " が無い"})
    sys.exit(0)
try:
    value = fn(**(request or {}))
except SystemExit as e:
    answer({"bridge": "SystemExit で止まった: " + repr(e.code)})
    sys.exit(0)
except Exception as e:
    code = getattr(e, "code", None)
    if isinstance(code, str) and code:
        answer({"code": code})
    else:
        answer({"bridge": "名前を持たない失敗: " + "".join(traceback.format_exception_only(type(e), e)).strip()[-400:]})
    sys.exit(0)
try:
    answer({"value": value})
except (TypeError, ValueError) as e:
    answer({"bridge": "返り値を JSON にできない: " + str(e)[-200:]})
`

let marks = 0

export async function callOperation(
  uc: string,
  operation: string,
  request: Record<string, unknown> | null,
  options: { cwd: string; env?: NodeJS.ProcessEnv; timeoutMs?: number },
): Promise<PyResult> {
  const entry = pythonEntry(uc, operation)
  const mark = `@@py-bridge-${process.pid}-${++marks}@@`
  const run = await runTool(['python3', '-c', DRIVER, join(REPO_ROOT, entry.file), entry.func, mark], {
    cwd: options.cwd,
    env: options.env ?? process.env,
    input: JSON.stringify(request ?? {}),
    timeoutMs: options.timeoutMs ?? 30_000,
  })
  const line = run.stdout.split('\n').find((l) => l.startsWith(mark))
  if (line === undefined) {
    const tail = run.stderr.trim().split('\n').slice(-3).join(' / ')
    throw new Unanswerable(`${uc}#${operation}（${entry.file} の ${entry.func}）が答えを返さない（終了の状態 ${run.code}）: ${tail.slice(0, 300)}`)
  }
  const out = JSON.parse(line.slice(mark.length)) as { value?: unknown; code?: string; bridge?: string }
  if (typeof out.code === 'string') return { code: out.code }
  if ('value' in out) return { value: out.value }
  throw new Unanswerable(`${uc}#${operation}（${entry.file} の ${entry.func}）: ${out.bridge ?? '答えの形が違う'}`)
}

export function pyAnswer(result: PyResult): Answer {
  if ('code' in result) return { error: result.code }
  const value = result.value
  if (value !== null && typeof value === 'object' && !Array.isArray(value)) return { response: value as Record<string, unknown> }
  throw new Unanswerable(`関数の返り値が契約の response の形（オブジェクト）でない: ${JSON.stringify(value)?.slice(0, 200)}`)
}
