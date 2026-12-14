import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const here = fileURLToPath(new URL('.', import.meta.url))
const root = process.env.TEST_RECORD_ROOT
const raw = process.env.TEST_RECORD_RAW
if (!root || !raw) throw new Error('記録つきの設定は tests/support/coverage/run.mjs から使う（TEST_RECORD_ROOT と TEST_RECORD_RAW が無い）')

const basePath = join(root, 'vitest.config.ts')
const base = existsSync(basePath) ? (await import(pathToFileURL(basePath).href)).default : {}
const test = base.test ?? {}
const list = (v) => (v === undefined ? [] : Array.isArray(v) ? v : [v])

export default {
  ...base,
  root,
  test: {
    ...test,
    setupFiles: [...list(test.setupFiles), join(here, 'child-env.mjs')],
    coverage: {
      enabled: true,
      provider: 'v8',
      include: [
        'src/**/*.{ts,tsx,js,mjs}',
        'portal/src/**/*.{ts,tsx,js,mjs}',
        'portal/static/**/*.{ts,tsx,js,mjs}',
        'scripts/**/*.{ts,tsx,js,mjs}',
      ],
      exclude: ['**/*.d.ts', '**/node_modules/**'],
      reporter: [['lcovonly', { file: 'lcov.info' }]],
      reportsDirectory: join(raw, 'ts'),
      reportOnFailure: true,
      clean: true,
    },
  },
}
