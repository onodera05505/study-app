import { readFileSync } from 'node:fs'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import {
  type FileRecord,
  type Place,
  type RecordRun,
  TOOLS,
  hitsOf,
  lineOf,
  placeRecord,
  recordPlace,
  removeTemps,
  runRecorded,
  sectionsOf,
} from './UC-035_fixture.local'

vi.setConfig({ testTimeout: 300_000, hookTimeout: 600_000 })

const PY = 'scripts/uc035_tool.py'
const SH = 'scripts/uc035_tool.sh'
const NODE = 'scripts/uc035_tool.mjs'

const swap = (rel: string, from: string, to: string): string => {
  const body = TOOLS[rel]
  if (!body.includes(from)) throw new Error(`仕込み: ${rel} に「${from}」が無い`)
  return body.replace(from, to)
}

const FAKES: Record<string, string> = {
  [PY]: swap(PY, '        copied()', '        unused()'),
  [SH]: swap(SH, 'if [ "$1" = never ]; then', 'if true; then'),
  [NODE]: swap(NODE, 'used(process.argv[2])', 'unused()'),
}

type Step = { name: string; inCopy: boolean; command: string[] }

const ORIGINALS: Step[] = [
  { name: 'py-original', inCopy: false, command: ['python3', PY, 'used', '@out'] },
  { name: 'sh-original', inCopy: false, command: ['bash', SH, 'used', '@out'] },
  { name: 'node-original', inCopy: false, command: ['node', NODE, '@out'] },
]

const WITH_FAKES: Step[] = [
  { name: 'py-original', inCopy: false, command: ['python3', PY, 'used', '@out'] },
  { name: 'py-fake', inCopy: true, command: ['python3', PY, 'copy'] },
  { name: 'sh-original', inCopy: false, command: ['bash', SH, 'used', '@out'] },
  { name: 'sh-fake', inCopy: true, command: ['bash', SH, 'used', '@out'] },
  { name: 'node-fake-1', inCopy: true, command: ['node', NODE] },
  { name: 'node-original', inCopy: false, command: ['node', NODE, '@out'] },
  { name: 'node-fake-2', inCopy: true, command: ['node', NODE] },
  { name: 'node-fake-3', inCopy: true, command: ['node', NODE] },
]

const placeTest = (fakes: Record<string, string>, steps: Step[]) => `import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterAll, expect, it as check } from 'vitest'

const place = join(import.meta.dirname, '..')
const fakes: Record<string, string> = ${JSON.stringify(fakes)}
const steps: { name: string; inCopy: boolean; command: string[] }[] = ${JSON.stringify(steps)}
const observed: Record<string, { status: number | null; stdout: string }> = {}
mkdirSync(join(place, 'out'), { recursive: true })

afterAll(() => {
  if (process.env.UC035_OBSERVED) writeFileSync(process.env.UC035_OBSERVED, JSON.stringify(observed, null, 2))
})

check('写し元の道具と、写しの置き場の同じ相対のパスに置いた中身の違う道具を回す', () => {
  const copy = mkdtempSync(join(tmpdir(), 'uc035-copy-'))
  try {
    for (const [rel, body] of Object.entries(fakes)) {
      mkdirSync(dirname(join(copy, rel)), { recursive: true })
      writeFileSync(join(copy, rel), body)
    }
    for (const step of steps) {
      const args = step.command.slice(1).map((a) => (a === '@out' ? join(place, 'out', step.name + '.txt') : a))
      const r = spawnSync(step.command[0], args, { cwd: step.inCopy ? copy : place, encoding: 'utf8' })
      observed[step.name] = { status: r.status, stdout: r.stdout }
    }
  } finally {
    rmSync(copy, { recursive: true, force: true })
  }
  expect(Object.keys(observed)).toHaveLength(steps.length)
})
`

const prepare = (steps: Step[], fakes: Record<string, string>): Place => {
  const p = recordPlace()
  p.remove('tests/tools.test.ts')
  p.remove('tests/once.test.ts')
  p.remove('tests/broken.test.ts')
  p.write('tests/different_content.test.ts', placeTest(fakes, steps))
  return p
}

let place: Place
let recorded: RecordRun
let records: FileRecord[]
let control: Place
let controlRun: RecordRun
let controlRecords: FileRecord[]
const observed = (p: Place, name: string) => JSON.parse(readFileSync(p.path(name), 'utf8')) as Record<string, { status: number | null; stdout: string }>

beforeAll(() => {
  control = prepare(ORIGINALS, {})
  controlRun = runRecorded(control, { UC035_OBSERVED: control.path('observed.json') })
  controlRecords = placeRecord(control) ?? []

  place = prepare(WITH_FAKES, FAKES)
  recorded = runRecorded(place, { UC035_OBSERVED: place.path('observed.json') })
  records = placeRecord(place) ?? []
})

afterAll(async () => {
  await removeTemps()
})

const out = () => `終了 ${recorded.status}\n${recorded.out}`

const fakeRan = (name: string) => {
  expect(recorded.status, out()).toBe(0)
  const o = observed(place, 'observed.json')
  expect(o[name]?.stdout, `仕込み: 中身の違う道具 ${name} が回っていない`).toContain('never')
}

const originalIn = (rel: string): FileRecord[] => {
  const s = sectionsOf(place, records, rel)
  expect(s.length, `仕込み: 記録に写し元の ${rel} が無い:\n${out()}`).toBeGreaterThan(0)
  return s
}

const hitLines = (sections: FileRecord[]): number[] =>
  [...new Set(sections.flatMap((s) => [...s.lines].filter(([, c]) => c > 0).map(([n]) => n)))].sort((a, b) => a - b)

const calledFunctions = (sections: FileRecord[]): string[] =>
  [...new Set(sections.flatMap((s) => [...s.functions].filter(([, c]) => c > 0).map(([n]) => n)))].sort()

describe('UC-035 テストを回して実行の記録を書き出し、どのテストからも動かないコードを門で見つけられるようにする', () => {
  describe('回した時点の中身が写し元のファイルと違う道具は、写し元のファイルの記録に載せない（REQ-590）', () => {
    // @covers REQ-590#different-content-python-not-listed
    it('写し元と同じ相対のパスに置いた中身の違う Python の道具を回すと、その道具の動いた行と呼ばれた関数は写し元のファイルの記録に載らない', () => {
      fakeRan('py-fake')
      const s = originalIn(PY)
      expect(hitsOf(s, lineOf(PY, "print('never')")), '中身の違う道具の動いた行が写し元に載った').toBe(0)
      expect(hitsOf(s, lineOf(PY, "print('never again')")), '中身の違う道具の動いた行が写し元に載った').toBe(0)
      expect(Math.max(...s.map((x) => x.functions.get('unused') ?? -1)), '中身の違う道具の呼ばれた関数が写し元に載った').toBe(0)
    })

    // @covers REQ-590#different-content-shell-not-listed
    it('写し元と同じ相対のパスに置いた中身の違うシェルの道具を回すと、その道具の動いた行は写し元のファイルの記録に載らない', () => {
      fakeRan('sh-fake')
      const s = originalIn(SH)
      expect(hitsOf(s, lineOf(SH, 'echo "never"')), '中身の違う道具の動いた行が写し元に載った').toBe(0)
    })

    // @covers REQ-590#different-content-node-not-listed
    it('写し元と同じ相対のパスに置いた中身の違う Node の道具を回すと、その道具の動いた行と呼ばれた関数は写し元のファイルの記録に載らない', () => {
      fakeRan('node-fake-1')
      const s = originalIn(NODE)
      expect(hitsOf(s, lineOf(NODE, "console.log('never')")), '中身の違う道具の動いた行が写し元に載った').toBe(0)
      expect(Math.max(...s.map((x) => x.functions.get('unused') ?? -1)), '中身の違う道具の呼ばれた関数が写し元に載った').toBe(0)
    })

    // @covers REQ-590#original-kept-with-different-copy
    it('同じ実行で写し元の Node の道具と中身の違う Node の道具の両方を回しても、写し元のファイルの動いた行と呼ばれた関数は、中身の違う道具を回さないときと同じに載る', () => {
      expect(controlRun.status, controlRun.out).toBe(0)
      fakeRan('node-fake-2')
      fakeRan('node-fake-3')
      const base = sectionsOf(control, controlRecords, NODE)
      expect(base.length, `仕込み: 中身の違う道具を回さない記録に ${NODE} が無い:\n${controlRun.out}`).toBeGreaterThan(0)
      expect(hitLines(base), '仕込み: 中身の違う道具を回さない記録で写し元の行が動いていない').toContain(lineOf(NODE, "writeFileSync(out, 'node wrote"))
      expect(calledFunctions(base), '仕込み: 中身の違う道具を回さない記録で used が呼ばれていない').toContain('used')
      const s = originalIn(NODE)
      const lines = hitLines(s)
      const functions = calledFunctions(s)
      expect(hitLines(base).filter((n) => !lines.includes(n)), '写し元の動いた行が消えた').toEqual([])
      expect(calledFunctions(base).filter((f) => !functions.includes(f)), '写し元の呼ばれた関数が消えた').toEqual([])
    })
  })
})
