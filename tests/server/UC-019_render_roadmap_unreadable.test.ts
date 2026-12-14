import { spawnSync } from 'node:child_process'
import { describe, expect, it } from 'vitest'
import { RENDER_SCRIPT, copyFixture, makeWorkspace, toolError, type Json, type Run, type Workspace } from './uc019_fixture'

const KEYS = ['itc', 'eng'] as const
const INSTRUCTIONS = (data: string) => `${data}/prompts/roadmap_learner.md`

function render(ws: Workspace, data: string): Run {
  const r = spawnSync('python3', [RENDER_SCRIPT, '--data', data], { cwd: ws.dir, encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 })
  let json: Json = undefined
  try {
    json = JSON.parse(r.stdout.trim())
  } catch {
    json = undefined
  }
  const e = toolError(json)
  return { status: r.status, stdout: r.stdout, stderr: r.stderr, json, code: e && typeof e.code === 'string' ? e.code : undefined }
}

function workspaceWith(key: string, roadmap: string | undefined, existing: boolean) {
  const ws = makeWorkspace()
  const data = `data/${key}`
  ws.remove(`${data}/roadmap.json`)
  if (roadmap !== undefined) ws.write(`${data}/roadmap.json`, roadmap)
  if (existing) ws.write(INSTRUCTIONS(data), '前からある指示\n')
  return { ws, data }
}

function expectRefusedWithDays(ws: Workspace, data: string) {
  const before = ws.snapshotTree()
  const r = render(ws, data)
  expect(r.status, r.stdout + r.stderr).toBe(1)
  expect(r.code, r.stdout).toBe('INVALID_INPUT')
  const e = toolError(r.json)
  expect(typeof e?.reason === 'string' && e.reason.length > 0, r.stdout).toBe(true)
  expect(e?.placeholders, r.stdout).toEqual(['days'])
  expect(ws.snapshotTree()).toEqual(before)
}

describe('UC-019 指示を描き出すときにロードマップが無いか読めない（REQ-526）', () => {
  for (const key of KEYS) {
    for (const existing of [false, true]) {
      const label = `${key}・前からある指示${existing ? 'あり' : 'なし'}`

      /** @covers REQ-526#roadmap-missing */
      it(`ロードマップのファイルが無ければ、差し込み days を挙げて断り、指示を書かない（${label}）`, () => {
        const { ws, data } = workspaceWith(key, undefined, existing)
        expectRefusedWithDays(ws, data)
      })

      for (const [kind, body] of [
        ['途中で切れた', '{ "units": ['],
        ['空のファイル', ''],
        ['JSON でない文', 'ロードマップ'],
      ] as const) {
        /** @covers REQ-526#roadmap-not-json */
        it(`ロードマップが JSON として読めない（${kind}）なら、差し込み days を挙げて断り、指示を書かない（${label}）`, () => {
          const { ws, data } = workspaceWith(key, body, existing)
          expectRefusedWithDays(ws, data)
        })
      }

      for (const [kind, body] of [
        ['配列', '[{ "days": 9 }]'],
        ['文字列', '"days"'],
        ['数', '9'],
        ['null', 'null'],
      ] as const) {
        /** @covers REQ-526#roadmap-not-object */
        it(`ロードマップが JSON だが object でない（${kind}）なら、差し込み days を挙げて断り、指示を書かない（${label}）`, () => {
          const { ws, data } = workspaceWith(key, body, existing)
          expectRefusedWithDays(ws, data)
        })
      }
    }
  }

  /** @covers REQ-526#roadmap-not-json */
  it('作り物の置き場 roadmap-unreadable から描き出すと、差し込み days を挙げて断り、指示を書かない', () => {
    const ws = makeWorkspace()
    const data = `${copyFixture(ws, 'roadmap-unreadable')}/data/itc`
    expectRefusedWithDays(ws, data)
  })
})
