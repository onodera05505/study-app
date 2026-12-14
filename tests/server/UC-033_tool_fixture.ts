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

export async function removeTemps(): Promise<void> {
  await Promise.all(temps.splice(0).map((dir) => rm(dir, { recursive: true, force: true })))
}

export type ToolRun = { code: number; stdout: string; stderr: string }

export function runTool(script: string, args: string[], cwd = ROOT): Promise<ToolRun> {
  return new Promise((resolve) => {
    execFile('python3', [join(ROOT, 'scripts', script), ...args], { cwd, maxBuffer: 1 << 24, timeout: 60_000 }, (error, stdout, stderr) => {
      const e = error as (Error & { code?: unknown }) | null
      resolve({ code: e ? (typeof e.code === 'number' ? e.code : 1) : 0, stdout, stderr })
    })
  })
}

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
