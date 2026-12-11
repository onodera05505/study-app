import { readFileSync } from 'node:fs'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { type Place, type RecordRun, recordPlace, removeTemps, runPlain, runRecorded } from './UC-035_fixture.local'

vi.setConfig({ testTimeout: 300_000, hookTimeout: 600_000 })

const WAITING_TOOLS: Record<string, string> = {
  'scripts/uc035_wait.py': [
    'import sys',
    '',
    '',
    'def main(out):',
    "    print('python started', flush=True)",
    '    sys.stdin.readline()',
    "    with open(out, 'w') as f:",
    "        f.write('python wrote\\n')",
    "    print('python stdout')",
    "    print('python stderr', file=sys.stderr)",
    '    sys.exit(6)',
    '',
    '',
    "if __name__ == '__main__':",
    '    main(sys.argv[1])',
    '',
  ].join('\n'),
  'scripts/uc035_wait.sh': [
    '#!/bin/bash',
    'set -e',
    'echo "shell started"',
    'read -r line',
    'echo "shell stdout"',
    'echo "shell stderr" >&2',
    "printf 'shell wrote\\n' > \"$1\"",
    'echo "shell end"',
    'fail() {',
    '  false',
    '  return',
    '}',
    'settle() {',
    '  [ -s "$1" ]',
    '  return $(($? + 5))',
    '}',
    'fail || echo "shell failed $?"',
    'settle "$1" || code=$?',
    'echo "shell settled $code"',
    'exit $((code + 2))',
    '',
  ].join('\n'),
  'scripts/uc035_wait.mjs': [
    "import { readFileSync, writeFileSync, writeSync } from 'node:fs'",
    '',
    "writeSync(1, 'node started\\n')",
    'readFileSync(0)',
    "writeFileSync(process.argv[2], 'node wrote\\n')",
    "console.log('node stdout')",
    "console.error('node stderr')",
    'process.exitCode = 8',
    '',
  ].join('\n'),
}

const KINDS = {
  python: { command: ['python3', 'scripts/uc035_wait.py'], variable: 'TEST_RECORD_RAW' },
  shell: { command: ['bash', 'scripts/uc035_wait.sh'], variable: 'TEST_RECORD_RAW' },
  node: { command: ['node', 'scripts/uc035_wait.mjs'], variable: 'NODE_V8_COVERAGE' },
}

const FORMS = ['unwritable-from-start', 'vanishing-while-running'] as const

const PLACE_TEST = `import { spawn } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, expect, it as check } from 'vitest'

const place = join(import.meta.dirname, '..')
const kinds: Record<string, { command: string[]; variable: string }> = ${JSON.stringify(KINDS)}
const forms: string[] = ${JSON.stringify(FORMS)}
const observed: Record<string, unknown> = {}
const applied: string[] = []
mkdirSync(join(place, 'out'), { recursive: true })
const blocker = join(place, 'out', 'blocker')
writeFileSync(blocker, 'ふつうのファイル')

afterAll(() => {
  if (process.env.UC035_OBSERVED) writeFileSync(process.env.UC035_OBSERVED, JSON.stringify({ ...observed, applied }, null, 2))
})

const run = (kind: string, form: string) =>
  new Promise<void>((resolve) => {
    const name = kind + '-' + form
    const { command, variable } = kinds[kind]
    const file = join(place, 'out', name + '.txt')
    rmSync(file, { force: true })
    const env: Record<string, string | undefined> = { ...process.env }
    let vanish: string | undefined
    if (process.env[variable]) {
      if (form === 'unwritable-from-start') {
        env[variable] = join(blocker, 'raw')
      } else {
        vanish = mkdtempSync(join(tmpdir(), 'uc035-vanish-'))
        env[variable] = vanish
      }
      applied.push(name)
    }
    const child = spawn(command[0], [...command.slice(1), file], { cwd: place, env })
    let stdout = ''
    let stderr = ''
    let released = false
    child.stdin.on('error', () => undefined)
    child.stdout.setEncoding('utf8')
    child.stderr.setEncoding('utf8')
    child.stdout.on('data', (d: string) => {
      stdout += d
      if (!released && stdout.includes('started')) {
        released = true
        if (vanish) rmSync(vanish, { recursive: true, force: true })
        child.stdin.end('go\\n')
      }
    })
    child.stderr.on('data', (d: string) => {
      stderr += d
    })
    child.on('close', (status: number | null) => {
      if (vanish) rmSync(vanish, { recursive: true, force: true })
      observed[name] = { stdout, stderr, status, file: existsSync(file) ? readFileSync(file, 'utf8') : null }
      resolve()
    })
  })

for (const kind of Object.keys(kinds)) {
  check(kind + ' の道具を、記録の置き場に書けない形で回す', async () => {
    for (const form of forms) await run(kind, form)
    expect(forms.every((form) => observed[kind + '-' + form] !== undefined)).toBe(true)
  })
}
`

let place: Place
let plain: RecordRun
let recorded: RecordRun
const observed = (name: string) => JSON.parse(readFileSync(place.path(name), 'utf8')) as Record<string, any>

beforeAll(() => {
  place = recordPlace()
  place.remove('tests/tools.test.ts')
  place.remove('tests/once.test.ts')
  place.remove('tests/broken.test.ts')
  for (const [rel, body] of Object.entries(WAITING_TOOLS)) place.write(rel, body)
  place.write('tests/unwritable.test.ts', PLACE_TEST)
  plain = runPlain(place, { UC035_OBSERVED: place.path('observed_plain.json'), NODE_V8_COVERAGE: '', TEST_RECORD_RAW: '' })
  recorded = runRecorded(place, { UC035_OBSERVED: place.path('observed_recorded.json') })
})

afterAll(async () => {
  await removeTemps()
})

const withoutStderr = (out: Record<string, any>) => ({ stdout: out?.stdout, status: out?.status, file: out?.file })

const sameWhenUnwritable = (kind: keyof typeof KINDS, stderrSkipped: readonly (typeof FORMS)[number][] = []) => {
  expect(plain.status, plain.out).toBe(0)
  const a = observed('observed_plain.json')
  expect(a.applied, '仕込み: 記録なしの実行に記録の置き場が渡っている').toEqual([])
  let b: Record<string, any> = {}
  expect(() => {
    b = observed('observed_recorded.json')
  }, `記録つきの実行で置き場のテストが回っていない:\n終了 ${recorded.status}\n${recorded.out}`).not.toThrow()
  for (const form of FORMS) {
    const name = `${kind}-${form}`
    expect(a[name], `記録なしで ${name} が回っていない`).toBeDefined()
    expect(a[name].status, `仕込み: ${name} が 0 でない値で終わっていない`).not.toBe(0)
    expect(a[name].file, `仕込み: ${name} がファイルを書き出していない`).not.toBeNull()
    expect(b.applied, `仕込み: 記録つきの ${name} に書けない記録の置き場が渡っていない`).toContain(name)
    if (stderrSkipped.includes(form)) {
      expect(withoutStderr(b[name]), `記録つきで ${name} の道具の標準出力・終了の状態・書き出すファイルが記録なしと違う`).toEqual(withoutStderr(a[name]))
    } else {
      expect(b[name], `記録つきで ${name} の道具の出す物が記録なしと違う`).toEqual(a[name])
    }
  }
}

describe('UC-035 テストを回して実行の記録を書き出し、どのテストからも動かないコードを門で見つけられるようにする', () => {
  describe('記録の置き場に書けないときも、道具の出す物は記録を取らないときと同じ（REQ-591）', () => {
    // @covers REQ-591#python-tool-same-when-unwritable
    it('記録の置き場に書けないときも、Python の道具の標準出力・標準エラー・終了の状態・書き出すファイルは、記録を取らずに回したときと同じ', () => {
      sameWhenUnwritable('python')
    })

    // @covers REQ-591#shell-tool-same-when-unwritable
    it('記録の置き場に書けないときも、途中で失敗した命令で止まる設定のシェルの道具が最後まで走り、標準出力・標準エラー・終了の状態・書き出すファイルは、記録を取らずに回したときと同じ', () => {
      expect(observed('observed_plain.json')['shell-unwritable-from-start']?.stdout, '仕込み: 記録なしでシェルの道具が最後まで走っていない').toContain('shell end')
      sameWhenUnwritable('shell')
    })

    // @covers REQ-591#node-tool-same-when-unwritable
    it('記録の置き場に書けないときも、Node の道具の標準出力・終了の状態・書き出すファイルは記録を取らずに回したときと同じで、道具が回る途中で消える置き場では標準エラーも同じ', () => {
      sameWhenUnwritable('node', ['unwritable-from-start'])
    })
  })
})
