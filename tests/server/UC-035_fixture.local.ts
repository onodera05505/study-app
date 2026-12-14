import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

export const ROOT = join(fileURLToPath(new URL('.', import.meta.url)), '..', '..')
const RUNNER = join(ROOT, 'tests', 'support', 'coverage', 'run.mjs')

const temps: string[] = []

export async function removeTemps(): Promise<void> {
  await Promise.all(temps.splice(0).map((dir) => rm(dir, { recursive: true, force: true })))
}

export const TOOLS: Record<string, string> = {
  'scripts/uc035_tool.py': [
    'import sys',
    '',
    '',
    'def used(out):',
    "    with open(out, 'w') as f:",
    "        f.write('python wrote\\n')",
    "    print('python stdout')",
    "    print('python stderr', file=sys.stderr)",
    '',
    '',
    'def copied():',
    "    print('python from copy')",
    '',
    '',
    'def unused():',
    "    print('never')",
    "    print('never again')",
    '',
    '',
    "if __name__ == '__main__':",
    "    if sys.argv[1] == 'copy':",
    '        copied()',
    '    else:',
    '        used(sys.argv[2])',
    '    sys.exit(3)',
    '',
  ].join('\n'),
  'scripts/uc035_once.py': ['def once():', "    print('once')", '', '', "if __name__ == '__main__':", '    once()', ''].join('\n'),
  'scripts/uc035_tool.sh': [
    '#!/bin/bash',
    'echo "shell stdout"',
    'echo "shell stderr" >&2',
    'if [ "$1" = never ]; then',
    '  echo "never"',
    'fi',
    "printf 'shell wrote\\n' > \"$2\"",
    'last() {',
    '  false',
    '  return',
    '}',
    'pick() {',
    '  [ "$1" = used ]',
    '  local hit=$?',
    '  return $((hit + 2))',
    '}',
    'last',
    'echo "shell last $?"',
    'pick "$1"',
    'code=$?',
    'echo "shell picked $code"',
    'exit $((code + 2))',
    '',
  ].join('\n'),
  'scripts/uc035_tool.mjs': [
    "import { writeFileSync } from 'node:fs'",
    '',
    'export function used(out) {',
    "  writeFileSync(out, 'node wrote\\n')",
    "  console.log('node stdout')",
    "  console.error('node stderr')",
    '}',
    '',
    'export function unused() {',
    "  console.log('never')",
    '}',
    '',
    'used(process.argv[2])',
    'process.exit(5)',
    '',
  ].join('\n'),
}

export const COPY_ONLY = 'scripts/uc035_only_in_copy.py'
const COPY_ONLY_BODY = ['def only():', "    print('only in copy')", '', '', "if __name__ == '__main__':", '    only()', ''].join('\n')

const TOOLS_TEST = `import { spawnSync } from 'node:child_process'
import { cpSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, expect, it as check } from 'vitest'

const place = join(import.meta.dirname, '..')
const observed: Record<string, unknown> = {}
const out = (name: string) => join(place, 'out', name)
mkdirSync(join(place, 'out'), { recursive: true })

const run = (name: string, command: string[], file: string) => {
  const r = spawnSync(command[0], command.slice(1), { cwd: place, encoding: 'utf8' })
  observed[name] = { stdout: r.stdout, stderr: r.stderr, status: r.status, file: readFileSync(file, 'utf8') }
}

afterAll(() => {
  if (process.env.UC035_OBSERVED) writeFileSync(process.env.UC035_OBSERVED, JSON.stringify(observed, null, 2))
})

check('Python の道具を置き場から回す', () => {
  run('python', ['python3', 'scripts/uc035_tool.py', 'used', out('python.txt')], out('python.txt'))
  expect(observed.python).toBeDefined()
})

check('シェルの道具を置き場から回す', () => {
  run('shell', ['bash', 'scripts/uc035_tool.sh', 'used', out('shell.txt')], out('shell.txt'))
  expect(observed.shell).toBeDefined()
})

check('Node の道具を置き場から回す', () => {
  run('node', ['node', 'scripts/uc035_tool.mjs', out('node.txt')], out('node.txt'))
  expect(observed.node).toBeDefined()
})

check('Python の道具を写しの置き場へ写して回す', () => {
  const copy = mkdtempSync(join(tmpdir(), 'uc035-copy-'))
  try {
    mkdirSync(join(copy, 'scripts'))
    cpSync(join(place, 'scripts', 'uc035_tool.py'), join(copy, 'scripts', 'uc035_tool.py'))
    writeFileSync(join(copy, ${JSON.stringify(COPY_ONLY)}), ${JSON.stringify(COPY_ONLY_BODY)})
    const a = spawnSync('python3', ['scripts/uc035_tool.py', 'copy'], { cwd: copy, encoding: 'utf8' })
    const b = spawnSync('python3', [${JSON.stringify(COPY_ONLY)}], { cwd: copy, encoding: 'utf8' })
    observed.copy = { status: a.status, stdout: a.stdout, onlyStatus: b.status }
    expect(a.stdout).toContain('python from copy')
  } finally {
    rmSync(copy, { recursive: true, force: true })
  }
})
`

const ONCE_TEST = `import { spawnSync } from 'node:child_process'
import { join } from 'node:path'
import { expect, it as check } from 'vitest'

check('一度だけの道具を回す', () => {
  const r = spawnSync('python3', ['scripts/uc035_once.py'], { cwd: join(import.meta.dirname, '..'), encoding: 'utf8' })
  expect(r.stdout).toContain('once')
})
`

export const BROKEN = { node: 4, python: 3 }

const BROKEN_TEST = `import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, it as check } from 'vitest'

check('生の記録の置き場へ読めない記録を書く', () => {
  let written = 0
  if (process.env.UC035_BROKEN && process.env.NODE_V8_COVERAGE) {
    mkdirSync(process.env.NODE_V8_COVERAGE, { recursive: true })
    for (let i = 0; i < ${BROKEN.node}; i++) {
      writeFileSync(join(process.env.NODE_V8_COVERAGE, \`coverage-9999\${i}-1-0.json\`), '{ "result": [ { "url": ')
      written++
    }
  }
  if (process.env.UC035_BROKEN && process.env.TEST_RECORD_RAW) {
    mkdirSync(join(process.env.TEST_RECORD_RAW, 'py'), { recursive: true })
    for (let i = 0; i < ${BROKEN.python}; i++) {
      writeFileSync(join(process.env.TEST_RECORD_RAW, 'py', \`.coverage.uc035broken.\${i}\`), 'not a record')
      written++
    }
  }
  expect(written >= 0).toBe(true)
})
`

export type Place = {
  dir: string
  path: (rel: string) => string
  write: (rel: string, content: string) => void
  remove: (rel: string) => void
}

export function recordPlace(): Place {
  const base = realpathSync(mkdtempSync(join(tmpdir(), 'uc035-place-')))
  temps.push(base)
  const dir = join(base, 'place')
  mkdirSync(dir)
  const path = (rel: string) => join(dir, rel)
  const write = (rel: string, content: string) => {
    mkdirSync(dirname(path(rel)), { recursive: true })
    writeFileSync(path(rel), content)
  }
  for (const [rel, body] of Object.entries(TOOLS)) write(rel, body)
  write('tests/tools.test.ts', TOOLS_TEST)
  write('tests/once.test.ts', ONCE_TEST)
  write('tests/broken.test.ts', BROKEN_TEST)
  symlinkSync(join(ROOT, 'node_modules'), path('node_modules'))
  return { dir, path, write, remove: (rel) => rmSync(path(rel), { recursive: true, force: true }) }
}

export type RecordRun = { status: number | null; stdout: string; stderr: string; out: string; seconds: number }

export function runRecorded(place: Place, env: Record<string, string> = {}, timeoutMs = 240_000): RecordRun {
  const started = Date.now()
  const r = spawnSync('node', [RUNNER], {
    cwd: ROOT,
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
    timeout: timeoutMs,
    env: { ...process.env, TEST_RECORD_ROOT: place.dir, ...env },
  })
  const stdout = r.stdout ?? ''
  const stderr = r.stderr ?? ''
  return { status: r.status, stdout, stderr, out: `${stdout}\n${stderr}`, seconds: (Date.now() - started) / 1000 }
}

export function runPlain(place: Place, env: Record<string, string> = {}): RecordRun {
  const started = Date.now()
  const r = spawnSync(join(ROOT, 'node_modules', '.bin', 'vitest'), ['run', '--root', place.dir], {
    cwd: place.dir,
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
    timeout: 120_000,
    env: { ...process.env, ...env },
  })
  const stdout = r.stdout ?? ''
  const stderr = r.stderr ?? ''
  return { status: r.status, stdout, stderr, out: `${stdout}\n${stderr}`, seconds: (Date.now() - started) / 1000 }
}

export type FileRecord = { sf: string; lines: Map<number, number>; functions: Map<string, number> }

export function readLcov(text: string): FileRecord[] {
  const out: FileRecord[] = []
  let cur: FileRecord | null = null
  for (const line of text.split('\n')) {
    if (line.startsWith('SF:')) {
      cur = { sf: line.slice(3).trim(), lines: new Map(), functions: new Map() }
      out.push(cur)
    } else if (cur && line.startsWith('DA:')) {
      const [n, c] = line.slice(3).split(',')
      cur.lines.set(Number(n), Number(c))
    } else if (cur && line.startsWith('FNDA:')) {
      const [c, ...name] = line.slice(5).split(',')
      cur.functions.set(name.join(','), Number(c))
    } else if (line.startsWith('end_of_record')) cur = null
  }
  return out
}

export const placeRecord = (place: Place): FileRecord[] | null =>
  existsSync(place.path('coverage/lcov.info')) ? readLcov(readFileSync(place.path('coverage/lcov.info'), 'utf8')) : null

export const sectionsOf = (place: Place, records: FileRecord[], rel: string) =>
  records.filter((r) => r.sf === rel || r.sf === place.path(rel) || r.sf.endsWith(`/${rel}`))

export const lineOf = (rel: string, needle: string): number => {
  const i = TOOLS[rel].split('\n').findIndex((l) => l.includes(needle))
  if (i < 0) throw new Error(`仕込み: ${rel} に「${needle}」が無い`)
  return i + 1
}

export const hitsOf = (sections: FileRecord[], line: number): number | undefined => {
  const hits = sections.map((s) => s.lines.get(line)).filter((h): h is number => h !== undefined)
  return hits.length ? Math.max(...hits) : undefined
}


export const RECORD_FILE = 'coverage/lcov.info'
