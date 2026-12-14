import { dirname } from 'node:path'
import { mkdir, writeFile } from 'node:fs/promises'
import { defineHandler, Unanswerable, type ExampleLine, type Operation } from '../kit/protocol'
import { callOperation, pyAnswer } from '../kit/py'
import { field, inShadow } from '../kit/tb'

const writeOperation: Operation = async (line: ExampleLine) => {
  const path = field(line.request, 'path')
  if (path === undefined) throw new Unanswerable(`${line.uc} ${line.operation}.${line.case} の request に path が無い`)
  if (line.case !== 'ok' && line.case !== 'exists' && line.case !== 'unwritable') throw new Unanswerable(`${line.uc} ${line.operation} の例 ${line.case} の前提を知らない`)
  return inShadow(async (shadow) => {
    if (line.case === 'ok' || line.case === 'exists') await mkdir(shadow.path(dirname(path)), { recursive: true })
    if (line.case === 'exists') await writeFile(shadow.path(path), '{}\n')
    return pyAnswer(await callOperation(line.uc, line.operation, line.request, { cwd: shadow.root }))
  })
}

export default defineHandler({
  uc: 'UC-026',
  parallel: true,
  operations: {
    writeUnitInput: writeOperation,
    writeRewriteBundle: writeOperation,
  },
})
