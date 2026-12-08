/** UC-037（文書の検査）と UC-038（取り込み・分類・書き直し・手順書の結果の検査）の道具を回す土台。
 *
 *  入口は `CLAUDE.md` の「操作 → 入口」の「道具を回す操作」の行: 操作名を snake_case にした `scripts/<名前>.py` を子プロセスで回す
 *  （checkDocs ＝ `scripts/check_docs.py`、checkFeedbackLedger ＝ `scripts/check_feedback_ledger.py` ほか）。
 *  request の各欄は同じ名前の引数（契約の先頭の決まり）。観測するのは、終了の状態と、標準出力と標準エラーの文だけ。
 *  前提を書き換えて作る影の根は UC-037_fixture.local.ts の toolShadow。 */

import { spawnSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

export const ROOT = join(fileURLToPath(new URL('.', import.meta.url)), '..', '..')

export type ToolRun = { status: number | null; stdout: string; stderr: string; out: string }

/** root を作業の場所にして、root の写しの道具を回す。 */
export function runTool(root: string, script: string, args: string[] = [], env: Record<string, string> = {}): ToolRun {
  const file = join(root, 'scripts', script)
  if (!existsSync(file)) throw new Error(`入口 scripts/${script} が無い`)
  const r = spawnSync('python3', [file, ...args], { cwd: root, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, timeout: 300_000, env: { ...process.env, ...env } })
  const stdout = r.stdout ?? ''
  const stderr = r.stderr ?? ''
  return { status: r.status, stdout, stderr, out: `${stdout}\n${stderr}`.split(root).join('<root>') }
}

/** リポジトリのまま道具を回す（読むだけの道具に限る）。 */
export const runReal = (script: string, args: string[] = []): ToolRun => runTool(ROOT, script, args)

/** 名前の無い例外で落ちていないこと（今の動きを写した要件は、名前の無い止まりを決めていない）。 */
export const crashed = (r: ToolRun) => /Traceback \(most recent call last\)/.test(r.stderr)
