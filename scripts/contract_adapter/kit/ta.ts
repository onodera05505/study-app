import { constants } from 'node:fs'
import { cp, mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { Unanswerable, type Answer, type ExampleLine } from './protocol'
import { REPO_ROOT, runTool, shadowRoot, toolAnswer, type Shadow } from './tool'

export type Place = {
  shadow: Shadow
  dir: string
  abs: (rel: string) => string
  exists: (rel: string) => Promise<boolean>
  write: (rel: string, content: string | Uint8Array) => Promise<void>
  writeJson: (rel: string, value: unknown) => Promise<void>
  readJson: <T = any>(rel: string) => Promise<T>
  remove: (rel: string) => Promise<void>
  copyFromRepo: (rel: string, to?: string, skip?: (relInside: string) => boolean) => Promise<void>
}

export async function makePlace(): Promise<Place> {
  const shadow = await shadowRoot()
  const dir = shadow.path('w')
  await mkdir(dir, { recursive: true })
  const abs = (rel: string) => join(dir, rel)
  const write = async (rel: string, content: string | Uint8Array) => {
    await mkdir(dirname(abs(rel)), { recursive: true })
    await writeFile(abs(rel), content)
  }
  return {
    shadow,
    dir,
    abs,
    exists: async (rel) => {
      try {
        await readFile(abs(rel))
        return true
      } catch {
        return false
      }
    },
    write,
    writeJson: (rel, value) => write(rel, `${JSON.stringify(value, null, 2)}\n`),
    readJson: async (rel) => JSON.parse(await readFile(abs(rel), 'utf8')),
    remove: (rel) => rm(abs(rel), { recursive: true, force: true }),
    copyFromRepo: async (rel, to = rel, skip) => {
      const from = join(REPO_ROOT, rel)
      await mkdir(dirname(abs(to)), { recursive: true })
      await cp(from, abs(to), {
        recursive: true,
        mode: constants.COPYFILE_FICLONE,
        filter: skip ? (source) => !skip(source.slice(from.length).replace(/^\//, '')) : undefined,
      })
    },
  }
}

export function argsOf(request: Record<string, unknown> | null): string[] {
  const args: string[] = []
  for (const [key, value] of Object.entries(request ?? {})) args.push(`--${key}`, String(value))
  return args
}

export async function runEntry(place: Place, script: string, line: ExampleLine): Promise<Answer> {
  const run = await runTool(['python3', join(REPO_ROOT, 'scripts', script), ...argsOf(line.request)], {
    cwd: place.dir,
    env: process.env,
  })
  return toolAnswer(run, (r) => {
    try {
      const value = JSON.parse(r.stdout.trim()) as unknown
      if (value !== null && typeof value === 'object' && !Array.isArray(value)) return value as Record<string, unknown>
    } catch {
    }
    throw new Unanswerable(`道具が終了の状態 0 で JSON 1 つの応答を出さなかった: ${r.stdout.trim().slice(0, 200)}`)
  })
}

export async function inPlace(line: ExampleLine, script: string, prepare: (place: Place) => Promise<void>): Promise<Answer> {
  const place = await makePlace()
  try {
    await prepare(place)
    return await runEntry(place, script, line)
  } finally {
    await place.shadow.cleanup()
  }
}

export const PNG_2X2 = new Uint8Array([
  137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 13, 73, 72, 68, 82, 0, 0, 0, 2, 0, 0, 0, 2, 8, 2, 0, 0, 0, 253, 212, 154, 115, 0, 0, 0, 16, 73, 68,
  65, 84, 120, 156, 99, 248, 207, 192, 0, 68, 12, 16, 10, 0, 31, 238, 3, 253, 139, 95, 20, 212, 0, 0, 0, 0, 73, 69, 78, 68, 174, 66, 96, 130,
])

export const NOT_A_FIGURE = '<?xml version="1.0" encoding="UTF-8"?>\n<note>これは図ではない</note>\n'
