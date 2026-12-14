import { cpSync, existsSync, lstatSync, readdirSync, readFileSync, statSync, unlinkSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { REGISTRY, LEARNINGS, ROOT, redact, removeShadows, runTool, shadow39, type Run, type Shadow39 } from './UC-039_fixture.local'

export { LEARNINGS, REGISTRY, ROOT, redact, removeShadows, type Run, type Shadow39 }

export const shadow42 = (name: string): Shadow39 => shadow39(`uc042-${name}`)

export function ownLearning(s: Shadow39, key: string): void {
  const at = s.path(`data/${key}`)
  if (existsSync(at) && lstatSync(at).isSymbolicLink()) unlinkSync(at)
  cpSync(join(ROOT, 'data', key), at, { recursive: true, filter: (src) => !/\/(pdfs|pages)(\/|$)/.test(src) })
}

export const run42 = (s: Shadow39, script: string, args: string[] = []): Promise<Run> => runTool(s, script, args)

export function jsonFiles(dir: string): string[] {
  if (!existsSync(dir)) return []
  return readdirSync(dir)
    .filter((n) => n.endsWith('.json'))
    .sort()
    .map((n) => join(dir, n))
}
export const readJson = (file: string): any => JSON.parse(readFileSync(file, 'utf8'))

export function snapshot(dir: string): Record<string, string> {
  const out: Record<string, string> = {}
  const walk = (d: string, rel: string) => {
    for (const n of readdirSync(d)) {
      const p = join(d, n)
      const r = rel ? `${rel}/${n}` : n
      if (statSync(p).isDirectory()) walk(p, r)
      else out[r] = readFileSync(p, 'utf8')
    }
  }
  if (existsSync(dir)) walk(dir, '')
  return out
}

export const outOf = (r: Run) => `終了 ${r.code}\n${redact(r.out)}`
export const writeText = writeFileSync
