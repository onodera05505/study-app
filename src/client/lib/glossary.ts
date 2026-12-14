import { useEffect, useSyncExternalStore } from 'react'
import { api } from './api'

export type GlossaryEntry = {
  term: string
  brief: string
  topicId: number | null
}

let cache: Map<string, GlossaryEntry> | null = null
let inflight = false
const listeners = new Set<() => void>()

function emit() {
  for (const fn of listeners) fn()
}

function subscribe(fn: () => void) {
  listeners.add(fn)
  return () => {
    listeners.delete(fn)
  }
}

function snapshot() {
  return cache
}

export function ensureGlossary() {
  if (cache || inflight) return
  inflight = true
  api<{ glossary: GlossaryEntry[] }>('/glossary')
    .then((d) => {
      cache = new Map(d.glossary.map((g) => [g.term, g]))
    })
    .catch(() => {
      cache = new Map()
    })
    .finally(() => {
      inflight = false
      emit()
    })
}

export function useGlossary(): Map<string, GlossaryEntry> | null {
  const g = useSyncExternalStore(subscribe, snapshot)
  useEffect(ensureGlossary, [])
  return g
}
