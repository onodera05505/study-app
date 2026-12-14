import { defineHandler, Unanswerable, type ExampleLine, type Operation } from '../kit/protocol'
import { callOperation, pyAnswer } from '../kit/py'
import { field, inShadow, writeJson } from '../kit/tb'
import type { Shadow } from '../kit/tool'

const EXPLANATION = {
  question_id: '2026r08-q97',
  content_key: '50bfe9f96eabc25f',
  correct: 'イ',
  correct_reason: '…',
  choices: [
    { label: 'ア', term: null, note: '…' },
    { label: 'イ', term: null, note: '正解。…' },
    { label: 'ウ', term: null, note: '…' },
    { label: 'エ', term: null, note: '…' },
  ],
}

function readOperation(okContent: unknown): Operation {
  return async (line: ExampleLine) => {
    const path = field(line.request, 'path')
    if (path === undefined) throw new Unanswerable(`${line.uc} ${line.operation}.${line.case} の request に path が無い`)
    const put: Record<string, ((shadow: Shadow) => Promise<void>) | undefined> = {
      ok: (shadow) => writeJson(shadow, path, okContent),
      missing: undefined,
      unreadable: (shadow) => shadow.write(path, '{"bundle": "expl_02", "items": ['),
    }
    if (!(line.case in put)) throw new Unanswerable(`${line.uc} ${line.operation} の例 ${line.case} の前提を知らない`)
    return inShadow(async (shadow) => {
      await put[line.case]?.(shadow)
      return pyAnswer(await callOperation(line.uc, line.operation, line.request, { cwd: shadow.root }))
    })
  }
}

const registryOperation: Operation = async (line) => {
  if (!['ok', 'unknown'].includes(line.case)) throw new Unanswerable(`${line.uc} ${line.operation} の例 ${line.case} の前提を知らない`)
  return inShadow(async (shadow) => pyAnswer(await callOperation(line.uc, line.operation, line.request, { cwd: shadow.root })))
}

export default defineHandler({
  uc: 'UC-022',
  parallel: true,
  operations: {
    readLearningKind: registryOperation,
    readExplanationBundle: readOperation({ bundle: 'expl_01', topics: [{ topic_id: 2, term: 'オープンソースソフトウェア', questions: [{ question_id: '2026r08-q97', content_key: '50bfe9f96eabc25f' }] }] }),
    readExplanations: readOperation({ bundle: 'expl_01', explanations: [EXPLANATION] }),
    readAnswerKeys: readOperation({ '2026r08': { '97': 'イ' } }),
    readPastQuestions: readOperation({
      exam: '2018h30h',
      questions: [{ number: 1, page: 1, text: '…', choices: { ア: '…', イ: '…', ウ: '…', エ: '…' }, has_figure: false, figure_description: null, confidence: 'high', notes: null }],
    }),
    readTopics: readOperation({ topic_count: 1, topics: [{ id: 9, term: 'ITガバナンス', aliases: [], questions: [] }] }),
    readTopicAliases: readOperation({ _comment: '仕込み', アジャイル: 'アジャイル開発' }),
    readMaterialFile: readOperation({ bundle: '01-1', materials: [{ topic_id: 395, term: '経営理念', explanation: '**経営理念**（企業理念）とは…', detail: '### しくみ\n…' }] }),
    readGlossaryOverrides: readOperation({ RPA: '…' }),
  },
})
