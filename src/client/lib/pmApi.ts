import targets from '../../shared/targets.json'
import { exam } from '../exam'
import { api } from './api'

export type PmFieldRow = {
  code: string
  name: string
  required: boolean
  caseCount: number
  scoredCaseCount: number
  goodRate: number | null
}

export type PmCaseRow = {
  id: string
  exam: string
  examLabel: string
  number: number
  title: string
  citation: string
  modified: boolean
  scored: boolean
}

export type PmFieldGuide = {
  field: { code: string; name: string; required: boolean }
  guide: { overview: string; body: string } | null
  cases: PmCaseRow[]
}

export type PmAnswerForm = 'choice' | 'blank' | 'text' | 'number'

export type PmChoose = 'one' | 'many'

export type PmItem = {
  id: string
  parentId: string | null
  level: number
  label: string
  prompt: string | null
  answerForm: PmAnswerForm | null
  charLimit: number | null
  choices: Record<string, string> | null
  choose: PmChoose | null
}

export type PmCaseFigure = {
  id: string
  label: string
  image: string | null
  tableMd: string | null
  description: string
}

export type PmCase = {
  id: string
  exam: string
  examLabel: string
  number: number
  field: string
  title: string
  citation: string
  modified: boolean
  body: string
  figures: PmCaseFigure[]
  items: PmItem[]
  openAttemptId: string | null
}

export type PmAnswer = { itemId: string; text: string }

export type PmSelfScore = 0 | 1 | 2

export type PmScore = { itemId: string; selfScore: PmSelfScore; pointsChecked: string[] }

export type PmTally = { good: number; partial: number; bad: number }

export type PmWhereToRead = { heading: string } | { figure: string }

export type PmRevealItem = {
  itemId: string
  answerExample: { text: string; alternatives: string[]; note?: string }
  points: { id: string; text: string }[]
  explanation: {
    whereToRead: PmWhereToRead[]
    reasoning: string
    pitfalls: string[]
    topics: { id: number; term: string }[]
  } | null
}

export type PmReveal = {
  items: PmRevealItem[]
  caseReview: { intent: string; review: string | null; source: string } | null
}

export type PmAttemptStatus = 'answering' | 'revealed' | 'scored'

export type PmAttempt = {
  id: string
  caseId: string
  status: PmAttemptStatus
  startedAt: number
  savedAt: number | null
  revealedAt: number | null
  scoredAt: number | null
  answers: PmAnswer[]
  reveal: PmReveal | null
  scores: PmScore[] | null
  tally: PmTally | null
}

export type PmAttemptRow = {
  id: string
  caseId: string
  caseTitle: string
  citation: string
  status: PmAttemptStatus
  startedAt: number
  revealedAt: number | null
  scoredAt: number | null
  tally: PmTally | null
}

export const PM_ANSWER_MAX_LENGTH = 400

export function hasPmSection(): boolean {
  const entry = (targets as Record<string, unknown>)[exam.key] as { pm?: unknown }
  return entry.pm != null
}

const seg = (s: string) => encodeURIComponent(s)

export function listPmFields() {
  return api<{ fields: PmFieldRow[] }>('/pm/fields')
}

export function readPmFieldGuide(code: string) {
  return api<PmFieldGuide>(`/pm/fields/${seg(code)}`)
}

export function readPmCase(id: string) {
  return api<PmCase>(`/pm/cases/${seg(id)}`)
}

export function startPmAttempt(id: string) {
  return api<PmAttempt>(`/pm/cases/${seg(id)}/attempts`, { method: 'POST' })
}

export function readPmAttempt(id: string) {
  return api<PmAttempt>(`/pm/attempts/${seg(id)}`)
}

export function savePmAnswers(id: string, answers: PmAnswer[]) {
  return api<PmAttempt>(`/pm/attempts/${seg(id)}/answers`, { method: 'PUT', body: { answers } })
}

export function revealPmAnswers(id: string, answers: PmAnswer[]) {
  return api<PmAttempt>(`/pm/attempts/${seg(id)}/reveal`, { method: 'POST', body: { answers } })
}

export function recordPmSelfScores(id: string, scores: PmScore[]) {
  return api<PmAttempt>(`/pm/attempts/${seg(id)}/scores`, { method: 'PUT', body: { scores } })
}

export function listPmAttempts(caseId: string) {
  return api<{ attempts: PmAttemptRow[] }>(`/pm/attempts?caseId=${seg(caseId)}`)
}

export function isNotFound(e: unknown): boolean {
  return (e as { status?: unknown } | null)?.status === 404
}

export function leavesOf(items: PmItem[]): PmItem[] {
  return items.filter((i) => i.answerForm !== null)
}

export const PM_CHOICE_SEPARATOR = '，'

export function joinPmChoices(choices: Record<string, string>, picked: ReadonlySet<string>): string {
  return Object.keys(choices)
    .filter((mark) => picked.has(mark))
    .join(PM_CHOICE_SEPARATOR)
}

export function splitPmChoices(text: string): string[] {
  return text ? text.split(PM_CHOICE_SEPARATOR) : []
}

export function countChars(text: string): number {
  return [...text.replace(/\r?\n/g, '')].length
}

export function formatPmTime(sec: number): string {
  const d = new Date(sec * 1000)
  const two = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}/${d.getMonth() + 1}/${d.getDate()} ${two(d.getHours())}:${two(d.getMinutes())}`
}

export const PM_STATUS_LABEL: Record<PmAttemptStatus, string> = {
  answering: '答え中',
  revealed: '答えを出した',
  scored: '自己採点を終えた',
}

export const PM_SCORE_MARK: Record<PmSelfScore, string> = { 2: '○', 1: '△', 0: '×' }
