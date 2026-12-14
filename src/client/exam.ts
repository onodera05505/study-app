import { examOf } from '../shared/exam'

export const exam = examOf(import.meta.env.VITE_EXAM as string | undefined)
