import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { callOperation, pyAnswer } from './py'
import { Unanswerable, type ExampleLine, type Operation } from './protocol'
import { makePlace, type Place } from './ta'
import { REPO_ROOT } from './tool'

export type Preconditions = Record<string, (place: Place, line: ExampleLine) => Promise<void>>

export async function copyFixtureDirs(place: Place, line: ExampleLine, kind: string): Promise<void> {
  const pattern = new RegExp(`^(tests/fixtures/${kind}/[a-z0-9-]+)(?:/|$)`)
  const seen = new Set<string>()
  for (const value of Object.values(line.request ?? {})) {
    if (typeof value !== 'string') continue
    const m = pattern.exec(value)
    if (!m || seen.has(m[1]) || !existsSync(join(REPO_ROOT, m[1]))) continue
    seen.add(m[1])
    await place.copyFromRepo(m[1])
  }
}

export function ioEntry(table: Preconditions, common: (place: Place, line: ExampleLine) => Promise<void> = async () => {}): Operation {
  return async (line) => {
    const prepare = table[line.case]
    if (!prepare) throw new Unanswerable(`${line.uc} ${line.operation}.${line.case}: 前提を決められない例の名前`)
    const place = await makePlace()
    try {
      await common(place, line)
      await prepare(place, line)
      return pyAnswer(await callOperation(line.uc, line.operation, line.request, { cwd: place.dir }))
    } finally {
      await place.shadow.cleanup()
    }
  }
}

export const BROKEN_JSON = '{ "broken": \n'
