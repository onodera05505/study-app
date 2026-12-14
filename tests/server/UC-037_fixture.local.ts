import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { ROOT, crashed, runReal, runTool, type ToolRun } from './UC-037_tool_fixture'

export { ROOT, crashed, runReal, type ToolRun }

const LINKED = new Set(['coverage', 'data', 'public', 'node_modules', '.harness', 'apm_modules', 'backups', 'full', 'dist', '.wrangler'])

const temps: string[] = []

export async function removeTemps(): Promise<void> {
  await Promise.all(temps.splice(0).map((dir) => rm(dir, { recursive: true, force: true })))
}

export type Shadow = {
  root: string
  path: (rel: string) => string
  read: (rel: string) => string
  write: (rel: string, content: string) => void
  remove: (rel: string) => void
  run: (script: string, args?: string[], env?: Record<string, string>) => ToolRun
}

export function toolShadow(opts: { copyData?: string[]; git?: boolean } = {}): Shadow {
  const base = mkdtempSync(join(tmpdir(), 'uc037-'))
  temps.push(base)
  const root = join(base, 'root')
  mkdirSync(root)
  const copyData = opts.copyData ?? []
  const cloned: string[] = []
  for (const name of readdirSync(ROOT)) {
    if (name === '.git') continue
    if (LINKED.has(name)) {
      if (name === 'data' && copyData.length) continue
      symlinkSync(join(ROOT, name), join(root, name))
    } else cloned.push(join(ROOT, name))
  }
  const cp = (from: string[], to: string) => {
    if (from.length === 0) return
    const args = process.platform === 'darwin' ? ['-cR', ...from, `${to}/`] : ['-R', '--reflink=auto', ...from, `${to}/`]
    const r = spawnSync('cp', args, { encoding: 'utf8' })
    if (r.status !== 0) throw new Error(`影の根を写せない: ${r.stderr}`)
  }
  cp(cloned, root)
  if (copyData.length) {
    const build = (dir: string) => {
      const from = join(ROOT, 'data', dir)
      const to = join(root, 'data', dir)
      mkdirSync(to, { recursive: true })
      const prefix = dir === '' ? '' : `${dir}/`
      for (const name of readdirSync(from)) {
        const rel = `${prefix}${name}`
        if (copyData.includes(rel)) cp([join(from, name)], to)
        else if (copyData.some((c) => c.startsWith(`${rel}/`))) build(rel)
        else symlinkSync(join(from, name), join(to, name))
      }
    }
    build('')
  }
  if (opts.git) trackLikeRepository(root)
  const path = (rel: string) => join(root, rel)
  return {
    root,
    path,
    read: (rel) => readFileSync(path(rel), 'utf8'),
    write: (rel, content) => {
      mkdirSync(dirname(path(rel)), { recursive: true })
      writeFileSync(path(rel), content)
    },
    remove: (rel) => rmSync(path(rel), { recursive: true, force: true }),
    run: (script, args = [], env = {}) => runTool(root, script, args, env),
  }
}

function git(cwd: string, args: string[], input?: string): string {
  const r = spawnSync('git', args, {
    cwd,
    input,
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
    env: { ...process.env, GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1' },
  })
  if (r.status !== 0) throw new Error(`git ${args.join(' ')} が通らない: ${r.stderr}`)
  return r.stdout
}

function trackLikeRepository(root: string): void {
  git(root, ['init', '-q'])
  git(root, ['update-index', '-z', '--index-info'], git(ROOT, ['ls-files', '-s', '-z']))
}
