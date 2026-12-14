import { spawnSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

export const ROOT = join(fileURLToPath(new URL('.', import.meta.url)), '..', '..')

export type ToolRun = { status: number | null; stdout: string; stderr: string; out: string }

export function runTool(root: string, script: string, args: string[] = [], env: Record<string, string> = {}): ToolRun {
  const file = join(root, 'scripts', script)
  if (!existsSync(file)) throw new Error(`入口 scripts/${script} が無い`)
  const r = spawnSync('python3', [file, ...args], { cwd: root, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, timeout: 300_000, env: { ...process.env, ...env } })
  const stdout = r.stdout ?? ''
  const stderr = r.stderr ?? ''
  return { status: r.status, stdout, stderr, out: `${stdout}\n${stderr}`.split(root).join('<root>') }
}

export const runReal = (script: string, args: string[] = []): ToolRun => runTool(ROOT, script, args)

export const crashed = (r: ToolRun) => /Traceback \(most recent call last\)/.test(r.stderr)
