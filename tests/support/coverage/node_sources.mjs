import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { Session } from 'node:inspector'
import { fileURLToPath } from 'node:url'
import vm from 'node:vm'

export const SOURCES_MARK = 'test-record-sources:'

export const digestOf = (bytes) => createHash('sha256').update(bytes).digest('hex')

function loadedFileUrls() {
  const urls = new Set()
  const session = new Session()
  session.connect()
  try {
    session.on('Debugger.scriptParsed', ({ params }) => {
      if (params.url.startsWith('file://') && !params.url.includes('/node_modules/')) urls.add(params.url)
    })
    session.post('Debugger.enable')
    session.post('Debugger.disable')
  } finally {
    session.disconnect()
  }
  return urls
}

function digestsOfLoadedFiles() {
  const digests = {}
  for (const url of loadedFileUrls()) {
    try {
      digests[url] = digestOf(readFileSync(fileURLToPath(url)))
    } catch {
      continue
    }
  }
  return digests
}

export function markSourcesInRecord() {
  try {
    const digests = digestsOfLoadedFiles()
    vm.runInThisContext('0', { filename: SOURCES_MARK + encodeURIComponent(JSON.stringify(digests)) })
  } catch {
    return
  }
}

export function readSourcesMark(url) {
  if (!url.startsWith(SOURCES_MARK)) return null
  try {
    const digests = JSON.parse(decodeURIComponent(url.slice(SOURCES_MARK.length)))
    return digests && typeof digests === 'object' ? digests : null
  } catch {
    return null
  }
}
