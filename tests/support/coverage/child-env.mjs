import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { keepPreloadInChildren, preloadOption, withPreload } from './node_children.mjs'

const here = dirname(fileURLToPath(import.meta.url))
const raw = process.env.TEST_RECORD_RAW
const venv = process.env.TEST_RECORD_VENV

if (raw && venv) {
  const bin = join(venv, 'bin')
  if (!(process.env.PATH ?? '').startsWith(bin + ':')) process.env.PATH = `${bin}:${process.env.PATH ?? ''}`
  process.env.COVERAGE_PROCESS_START = join(raw, 'coveragerc')
  process.env.BASH_ENV = join(here, 'bash_env.sh')
  process.env.TEST_RECORD_SH = join(raw, 'sh', 'trace.log')
  process.env.NODE_V8_COVERAGE = join(raw, 'v8')
  const preload = preloadOption(join(here, 'node_preload.mjs'))
  process.env.NODE_OPTIONS = withPreload(process.env.NODE_OPTIONS ?? '', preload)
  keepPreloadInChildren(preload)
}
