import { answerFrom, deviceWorld } from '../kit/tc'
import { defineHandler, type ExampleLine } from '../kit/protocol'

type LastPage = { path: string; label: string; topicId?: number; questionId?: string }

const TOPIC_PAGE: LastPage = { path: '/topics/412', label: '学習の単位の詳細' }
const QUESTION_PAGE: LastPage = { path: '/sessions/51d0', label: '分野別の演習' }
const TOPIC_READ = { label: '学習の単位「LTV」', topicId: 412 }
const QUESTION_READ = { label: '学習の単位「LTV」 の 3 問目', questionId: '51d0e9b7-6a24-4c83-9f15-7b2e0d8a43c6#2' }
const DRAFT = '単位「LTV」の 1÷解約率のところが分かりにく'

const requested = <T>(line: ExampleLine) => line.request as T

export default defineHandler({
  uc: 'UC-010',
  operations: {
    setLastPage: async (line) => {
      const w = await deviceWorld()
      if (line.case === 'unavailable') w.blockWrites()
      return answerFrom(() => {
        w.lastPage.setLastPage(requested<LastPage>(line))
        return { lastPage: w.lastPage.getLastPage() }
      })
    },
    annotateLastPage: async (line) => {
      const w = await deviceWorld()
      if (line.case === 'okQuestion') w.lastPage.setLastPage(QUESTION_PAGE)
      else if (line.case !== 'noRecord') w.lastPage.setLastPage(TOPIC_PAGE)
      if (line.case === 'unavailable') {
        w.blockReads()
        w.blockWrites()
      }
      return answerFrom(() => {
        w.lastPage.annotateLastPage(requested<Partial<LastPage>>(line))
        return { lastPage: w.lastPage.getLastPage() }
      })
    },
    readLastPage: async (line) => {
      const w = await deviceWorld()
      if (line.case !== 'none') {
        w.lastPage.setLastPage(TOPIC_PAGE)
        w.lastPage.annotateLastPage(TOPIC_READ)
      }
      if (line.case === 'okTopicThenQuestion') w.lastPage.annotateLastPage(QUESTION_READ)
      if (line.case === 'broken') w.corrupt(TOPIC_PAGE.path)
      if (line.case === 'unavailable') w.blockReads()
      return answerFrom(() => ({ lastPage: w.lastPage.getLastPage() }))
    },
    saveFeedbackDraft: async (line) => {
      const w = await deviceWorld()
      if (line.case === 'cleared') await w.feedbackDraft.setFeedbackDraft(DRAFT)
      if (line.case === 'unavailable') w.blockWrites()
      return answerFrom(async () => {
        await w.feedbackDraft.setFeedbackDraft(requested<{ body: string }>(line).body)
        return { body: await w.feedbackDraft.getFeedbackDraft() }
      })
    },
    readFeedbackDraft: async (line) => {
      const w = await deviceWorld()
      if (line.case === 'ok') await w.feedbackDraft.setFeedbackDraft(DRAFT)
      if (line.case === 'unavailable') {
        await w.feedbackDraft.setFeedbackDraft(DRAFT)
        w.blockReads()
      }
      return answerFrom(async () => ({ body: await w.feedbackDraft.getFeedbackDraft() }))
    },
  },
})
