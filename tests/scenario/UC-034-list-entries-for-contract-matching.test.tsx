import { spawnSync } from 'node:child_process'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import { type ListRun, ROOT, expectListed, routeKey, routesOf, runReal, tailOf, toolsOf } from '../server/UC-034_fixture'

const dir = mkdtempSync(join(tmpdir(), 'uc034-scenario-'))

afterAll(async () => {
  await rm(dir, { recursive: true, force: true })
})

describe('UC-034 入口の一覧を出し、契約と突き合わせられるようにする', () => {
  // @scenario UC-034
  it('運用者が入口の一覧を出すと、経路と道具が 1 行に 1 件ずつ重なりなく並び、その一覧を契約との突き合わせに渡せる', () => {
    const run: ListRun = runReal()
    expectListed(run, expect)
    const routes = routesOf(run).map(routeKey)
    const tools = toolsOf(run).map((t) => t.name)
    expect(routes.length, `経路の入口が出ていない:\n${tailOf(run)}`).toBeGreaterThan(0)
    expect(tools.length, `道具の入口が出ていない:\n${tailOf(run)}`).toBeGreaterThan(0)
    expect(new Set(routes).size, '同じ経路が 2 回出た').toBe(routes.length)
    expect(new Set(tools).size, '同じ道具が 2 回出た').toBe(tools.length)

    const file = join(dir, 'entries.jsonl')
    writeFileSync(file, run.stdout)
    const matched = spawnSync('node', [join(ROOT, '.harness', 'bin', 'harness.mjs'), 'lint', 'entries', '--from', file], { cwd: ROOT, encoding: 'utf8' })
    const out = `${matched.stdout}\n${matched.stderr}`
    expect(matched.status, `突き合わせが一覧を受け取れずに止まった:\n${out}`).not.toBe(2)
    expect(out, `突き合わせが一覧を読めない（E4）:\n${out}`).not.toMatch(/\bE4\b/)
  }, 180_000)
})
