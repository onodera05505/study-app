import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { ROOT, spawn, type Ws } from './UC-027_fixture'

export * from './UC-027_fixture'

const TOOL_ROOT_COPIED = new Set(['scripts', 'src', 'portal', 'tsconfig.json', 'tsconfig.node.json'])
const TOOL_ROOT_OMITTED = new Set(['.git', 'dist', 'data', 'public', '.wrangler', 'coverage', 'backups'])
function ensureToolRoot(ws: Ws): void {
  if (fs.existsSync(ws.abs('scripts/check_render.sh'))) return
  const copied: string[] = []
  for (const name of fs.readdirSync(ROOT)) {
    if (TOOL_ROOT_OMITTED.has(name) || name.startsWith('.worker-build') || fs.existsSync(ws.abs(name))) continue
    if (TOOL_ROOT_COPIED.has(name)) copied.push(path.join(ROOT, name))
    else fs.symlinkSync(path.join(ROOT, name), ws.abs(name))
  }
  const r = spawnSync('cp', process.platform === 'darwin' ? ['-cR', ...copied, `${ws.dir}/`] : ['-R', ...copied, `${ws.dir}/`], { encoding: 'utf8' })
  if (r.status !== 0) throw new Error(`仕込み: 道具の根を写せない: ${r.stderr}`)
}

export const checkRender = (ws: Ws, learning = ws.learning) => {
  ensureToolRoot(ws)
  return spawn(ws, 'bash', [ws.abs('scripts/check_render.sh'), learning])
}

export const workingTreeSeed = (learning: string): string => fs.readFileSync(path.join(ROOT, 'data', learning, 'seed.sql'), 'utf8')
