/** UC-033「確定した契約の実例を実装に当て、契約どおりに応えない版を見つける」のうち、作り手の道具の断りの名前（REQ-571）のテストの土台。
 *
 *  入口は作り手の道具（`scripts/<操作名を snake_case にした名前>.py`。`CLAUDE.md` の「操作 → 入口」）。子プロセスで回し、標準出力の断りの名前を読む。
 *  学びの置き場を写した作業の場所（dataShadow）は一時の置き場に作り、リポジトリは書き換えない。 */

import { execFile } from 'node:child_process'
import { mkdirSync, mkdtempSync, readdirSync, symlinkSync, writeFileSync } from 'node:fs'
import { rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

export const ROOT = join(fileURLToPath(new URL('.', import.meta.url)), '..', '..')

const temps: string[] = []
const tempDir = (name: string) => {
  const dir = mkdtempSync(join(tmpdir(), `uc033-${name}-`))
  temps.push(dir)
  return dir
}

/** 作った一時の置き場をすべて消す。 */
export async function removeTemps(): Promise<void> {
  await Promise.all(temps.splice(0).map((dir) => rm(dir, { recursive: true, force: true })))
}

export type ToolRun = { code: number; stdout: string; stderr: string }

/** 道具を子プロセスで 1 回回す（`scripts/<名前>` を python3 で。作業の場所は cwd）。 */
export function runTool(script: string, args: string[], cwd = ROOT): Promise<ToolRun> {
  return new Promise((resolve) => {
    execFile('python3', [join(ROOT, 'scripts', script), ...args], { cwd, maxBuffer: 1 << 24, timeout: 60_000 }, (error, stdout, stderr) => {
      const e = error as (Error & { code?: unknown }) | null
      resolve({ code: e ? (typeof e.code === 'number' ? e.code : 1) : 0, stdout, stderr })
    })
  })
}

/** 道具の断りの名前の読み方（`CLAUDE.md` の「操作 → 入口」）: 標準出力の全体を JSON として読み、
 *  読めなければ最後の空でない行を JSON として読んで、その `error.code`。読めなければ undefined。 */
export function refusalOf(stdout: string): { code?: unknown; reason?: unknown } | undefined {
  const read = (text: string) => {
    try {
      const v = JSON.parse(text) as { error?: { code?: unknown; reason?: unknown } }
      return v && typeof v === 'object' && v.error && typeof v.error === 'object' ? v.error : undefined
    } catch {
      return undefined
    }
  }
  const whole = read(stdout)
  if (whole) return whole
  const last = stdout
    .split('\n')
    .filter((l) => l.trim() !== '')
    .pop()
  return last === undefined ? undefined : read(last)
}

/** 学びの置き場を写した作業の場所。`data/<学び>/` の中身は元へのリンクで、`omit` の物を置かず、`replace` の物を中身で置く。
 *  `src` も元へのリンクにする（登録簿の場所を作業の場所から読む道具でも同じ登録簿を読む）。 */
export function dataShadow(learning: string, opts: { omit?: string[]; replace?: Record<string, string> } = {}): string {
  const cwd = tempDir('data')
  const dir = join(cwd, 'data', learning)
  mkdirSync(dir, { recursive: true })
  const omit = new Set([...(opts.omit ?? []), ...Object.keys(opts.replace ?? {})])
  for (const name of readdirSync(join(ROOT, 'data', learning))) if (!omit.has(name)) symlinkSync(join(ROOT, 'data', learning, name), join(dir, name))
  for (const [name, body] of Object.entries(opts.replace ?? {})) writeFileSync(join(dir, name), body)
  symlinkSync(join(ROOT, 'src'), join(cwd, 'src'))
  return cwd
}
