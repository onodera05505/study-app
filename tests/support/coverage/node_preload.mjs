import { fileURLToPath } from 'node:url'
import { isMainThread } from 'node:worker_threads'
import { keepPreloadInChildren, preloadOption } from './node_children.mjs'
import { markSourcesInRecord } from './node_sources.mjs'

if (isMainThread && process.env.NODE_V8_COVERAGE) {
  keepPreloadInChildren(preloadOption(fileURLToPath(import.meta.url)))
  process.on('exit', markSourcesInRecord)
}
