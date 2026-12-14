import { defineHandler, Unanswerable, type ExampleLine, type Operation } from '../kit/protocol'
import { callOperation, pyAnswer } from '../kit/py'
import { field, inShadow, writeJson } from '../kit/tb'
import type { Shadow } from '../kit/tool'

function readOperation(okContent: unknown): Operation {
  return async (line: ExampleLine) => {
    const path = field(line.request, 'path')
    if (path === undefined) throw new Unanswerable(`${line.uc} ${line.operation}.${line.case} の request に path が無い`)
    const put: Record<string, ((shadow: Shadow) => Promise<void>) | undefined> = {
      ok: (shadow) => writeJson(shadow, path, okContent),
      missing: undefined,
      unreadable: (shadow) => shadow.write(path, '{"items": ['),
    }
    if (!(line.case in put)) throw new Unanswerable(`${line.uc} ${line.operation} の例 ${line.case} の前提を知らない`)
    return inShadow(async (shadow) => {
      await put[line.case]?.(shadow)
      return pyAnswer(await callOperation(line.uc, line.operation, line.request, { cwd: shadow.root }))
    })
  }
}

const readLearningKind: Operation = async (line) => {
  if (!['ok', 'unknown'].includes(line.case)) throw new Unanswerable(`UC-018 readLearningKind の例 ${line.case} の前提を知らない`)
  return inShadow(async (shadow) => pyAnswer(await callOperation(line.uc, line.operation, line.request, { cwd: shadow.root })))
}

const readFigure: Operation = async (line) => {
  const src = field(line.request, 'src')
  if (src === undefined) throw new Unanswerable('UC-018 readFigure の request に src が無い')
  if (!['ok', 'missing'].includes(line.case)) throw new Unanswerable(`UC-018 readFigure の例 ${line.case} の前提を知らない`)
  return inShadow(async (shadow) => {
    if (line.case === 'ok') await shadow.write(`public${src}`, '<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"/>\n')
    return pyAnswer(await callOperation(line.uc, line.operation, line.request, { cwd: shadow.root }))
  })
}

export default defineHandler({
  uc: 'UC-018',
  parallel: true,
  operations: {
    readLearningKind,
    readTopics: readOperation({ topics: [{ id: 9, term: 'ITガバナンス' }] }),
    readPastQuestions: readOperation({ questions: [{ text: '…' }] }),
    readMaterialFile: readOperation({ materials: [{ topic_id: 395, term: '経営理念（企業理念）', explanation: '**経営理念**（企業理念）とは…', detail: '### …' }] }),
    readMaterialBundle: readOperation({ topics: [{ topic_id: 10 }] }),
    readFigure,
  },
})
