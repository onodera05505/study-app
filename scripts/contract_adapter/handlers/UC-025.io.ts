import { defineHandler, Unanswerable, type ExampleLine, type Operation } from '../kit/protocol'
import { callOperation, pyAnswer } from '../kit/py'
import { field, inShadow, writeJson } from '../kit/tb'
import type { Shadow } from '../kit/tool'

const FIGURE_1 = {
  topic_id: 1,
  term: 'サービスデスク',
  figures: [{ id: 1, type: 'blocks', after: '### 窓口を一つにする理由', caption: '問合せの窓口を一つにまとめる流れを表します。', nodes: [], edges: [] }],
}
const BUNDLE_21_2 = {
  bundle: '21-2',
  materials: [{ topic_id: 201, term: '選択・結合', explanation: '**選択・結合**とは、…です。', detail: '### 3 つの関係演算の違い\n…' }],
}

function readOperation(okContent: unknown): Operation {
  return async (line: ExampleLine) => {
    const path = field(line.request, 'path')
    if (path === undefined) throw new Unanswerable(`${line.uc} ${line.operation}.${line.case} の request に path が無い`)
    const put: Record<string, ((shadow: Shadow) => Promise<void>) | undefined> = {
      ok: (shadow) => writeJson(shadow, path, okContent),
      missing: undefined,
      unreadable: (shadow) => shadow.write(path, '{"topic_id": 2, "figures": ['),
    }
    if (!(line.case in put)) throw new Unanswerable(`${line.uc} ${line.operation} の例 ${line.case} の前提を知らない`)
    return inShadow(async (shadow) => {
      await put[line.case]?.(shadow)
      return pyAnswer(await callOperation(line.uc, line.operation, line.request, { cwd: shadow.root }))
    })
  }
}

export default defineHandler({
  uc: 'UC-025',
  parallel: true,
  operations: {
    readFigureSpec: readOperation(FIGURE_1),
    readRewrittenMaterialFile: readOperation(BUNDLE_21_2),
  },
})
