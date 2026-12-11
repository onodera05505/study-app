import childProcess from 'node:child_process'
import { syncBuiltinESMExports } from 'node:module'
import { promisify } from 'node:util'

export const preloadOption = (path) => `--import=${JSON.stringify(path)}`

export const withPreload = (options, preload) => (options.includes(preload) ? options : options ? `${options} ${preload}` : preload)

const SPAWNERS = ['spawn', 'spawnSync', 'exec', 'execSync', 'execFile', 'execFileSync', 'fork']

function optionsAt(args) {
  for (let i = 1; i < args.length; i++) {
    const a = args[i]
    if (a !== null && typeof a === 'object' && !Array.isArray(a)) return i
  }
  return -1
}

function keepPreload(args, preload) {
  const at = optionsAt(args)
  if (at < 0) return args
  const env = args[at].env
  if (env === null || typeof env !== 'object' || !env.NODE_V8_COVERAGE) return args
  const options = typeof env.NODE_OPTIONS === 'string' ? env.NODE_OPTIONS : ''
  const kept = withPreload(options, preload)
  if (kept === options) return args
  const copy = [...args]
  copy[at] = { ...args[at], env: { ...env, NODE_OPTIONS: kept } }
  return copy
}

const kept = new WeakSet()

export function keepPreloadInChildren(preload) {
  let changed = false
  for (const name of SPAWNERS) {
    const original = childProcess[name]
    if (typeof original !== 'function' || kept.has(original)) continue
    const wrapped = function (...args) {
      return original.apply(this, keepPreload(args, preload))
    }
    const promised = original[promisify.custom]
    if (typeof promised === 'function') {
      Object.defineProperty(wrapped, promisify.custom, {
        value: function (...args) {
          return promised.apply(this, keepPreload(args, preload))
        },
        enumerable: false,
        writable: false,
        configurable: true,
      })
    }
    kept.add(wrapped)
    childProcess[name] = wrapped
    changed = true
  }
  if (changed) syncBuiltinESMExports()
}
