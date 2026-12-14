import { spawnSync } from 'node:child_process'
import { constants, copyFileSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, readlinkSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

export const ROOT = join(fileURLToPath(new URL('.', import.meta.url)), '..', '..')

const LINKED = ['data', 'public']

const temps: string[] = []

export async function removeTemps(): Promise<void> {
  await Promise.all(temps.splice(0).map((dir) => rm(dir, { recursive: true, force: true })))
}

export function git(root: string, args: string[]): { status: number | null; stdout: string } {
  const r = spawnSync('git', args, {
    cwd: root,
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
    env: { ...process.env, GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1' },
  })
  return { status: r.status, stdout: r.stdout ?? '' }
}

export type Run = { status: number | null; stdout: string; stderr: string; out: string }

export type TrackedShadow = {
  root: string
  path: (rel: string) => string
  read: (rel: string) => string
  write: (rel: string, content: string) => void
  track: (rel: string) => void
  tracked: (rel: string) => boolean
  ignored: (rel: string) => boolean
  checkDocs: () => Run
  unverifiable: (kind: 'no-git' | 'refused') => void
}

export function trackedShadow(): TrackedShadow {
  const base = mkdtempSync(join(tmpdir(), 'uc037-git-'))
  temps.push(base)
  const root = join(base, 'root')
  const home = join(base, 'home')
  mkdirSync(root)
  mkdirSync(home)
  const listed = spawnSync('git', ['ls-files', '-z'], { cwd: ROOT, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 }).stdout.split('\0')
  for (const rel of listed) {
    if (!rel || LINKED.some((d) => rel.startsWith(`${d}/`))) continue
    const from = join(ROOT, rel)
    const st = lstatSync(from, { throwIfNoEntry: false })
    if (!st) continue
    const to = join(root, rel)
    mkdirSync(dirname(to), { recursive: true })
    if (st.isSymbolicLink()) symlinkSync(readlinkSync(from), to)
    else if (st.isFile()) copyFileSync(from, to, constants.COPYFILE_FICLONE)
  }
  for (const d of LINKED) if (existsSync(join(ROOT, d))) symlinkSync(join(ROOT, d), join(root, d))
  const must = (args: string[]) => {
    const r = git(root, args)
    if (r.status !== 0) throw new Error(`git ${args.join(' ')} が通らない`)
  }
  must(['init', '-q'])
  must(['add', '-A'])
  const path = (rel: string) => join(root, rel)
  return {
    root,
    path,
    read: (rel) => readFileSync(path(rel), 'utf8'),
    write: (rel, content) => {
      mkdirSync(dirname(path(rel)), { recursive: true })
      writeFileSync(path(rel), content)
    },
    track: (rel) => must(['add', '-f', '--', rel]),
    tracked: (rel) => git(root, ['ls-files', '--error-unmatch', '--', rel]).status === 0,
    ignored: (rel) => git(root, ['check-ignore', '-q', '--', rel]).status === 0,
    checkDocs: () => {
      const r = spawnSync('python3', [path('scripts/check_docs.py'), '--root', root], {
        cwd: root,
        encoding: 'utf8',
        maxBuffer: 64 * 1024 * 1024,
        timeout: 300_000,
        env: { ...process.env, HOME: home },
      })
      const stdout = r.stdout ?? ''
      const stderr = r.stderr ?? ''
      return { status: r.status, stdout, stderr, out: `${stdout}\n${stderr}`.split(root).join('<root>') }
    },
    unverifiable: (kind) => {
      rmSync(path('.git'), { recursive: true, force: true })
      if (kind === 'refused') writeFileSync(path('.git'), `gitdir: ${join(base, 'no-such-git-dir')}\n`)
    },
  }
}

export const crashed = (r: Run) => /Traceback \(most recent call last\)/.test(r.stderr)
