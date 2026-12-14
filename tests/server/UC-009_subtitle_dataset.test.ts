import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import app from '../../src/server/index'
import type { Bindings } from '../../src/server/lib/db'
import { issueToken } from '../../src/server/lib/auth'
import { learningD1, sqliteOf } from '../portal/repay_UC-014_sqlite_d1'

vi.setConfig({ testTimeout: 60_000, hookTimeout: 120_000 })

const ROOT = fileURLToPath(new URL('../../', import.meta.url))
const BUILD = path.join(ROOT, 'scripts', 'build_target_dataset.py')
const SEED = path.join(ROOT, 'scripts', 'build_seed.py')
const LEARNING = 'itc'
const SECRET = 'test-secret'
const USER = { id: 'u-1', name: '学ぶ人', role: 'MEMBER' }

type Json = Record<string, any>

const SUBTITLE = '経営の課題を IT で解く役割'
const PAREN = '（括弧書きの補足）'
const HAS_PAREN = /[（(].+[）)]/

const pick = { withSubtitle: 0, parenName: 0, plainName: 0 }

let ws: string
let plainOrders: number[] = []
let roadmapUnits: Json[]
let build: { status: number | null; out: string }
let dataset: Json[] = []
let d1: D1Database | null = null
let seedError = ''

const run = (script: string) => {
  const r = spawnSync('python3', [script, '--data', `data/${LEARNING}`], { cwd: ws, encoding: 'utf8' })
  return { status: r.status, out: `${r.stdout}\n${r.stderr}` }
}

function renameEverywhere(dir: string, from: string, to: string) {
  const walk = (v: unknown): unknown => {
    if (typeof v === 'string') return v === from ? to : v
    if (Array.isArray(v)) return v.map(walk)
    if (v && typeof v === 'object')
      return Object.fromEntries(Object.entries(v).map(([k, x]) => [k === from ? to : k, walk(x)]))
    return v
  }
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const f = path.join(dir, e.name)
    if (e.isDirectory()) renameEverywhere(f, from, to)
    else if (e.name.endsWith('.json')) {
      const body = fs.readFileSync(f, 'utf8')
      if (!body.includes(JSON.stringify(from))) continue
      fs.writeFileSync(f, JSON.stringify(walk(JSON.parse(body)), null, 2))
    }
  }
}

const unitOf = (order: number) => {
  const u = roadmapUnits.find((x) => x.order === order)
  if (!u) throw new Error(`ロードマップのデータに学ぶ順 ${order} の単位が無い（この検査は空振りになる）`)
  return u
}

const datasetOf = (term: string) => {
  const t = dataset.filter((x) => x.term === term)
  expect(t, `投入データに名前「${term}」の論点がちょうど 1 つない`).toHaveLength(1)
  return t[0]
}

beforeAll(async () => {
  ws = fs.mkdtempSync(path.join(tmpdir(), 'uc009-subtitle-'))
  fs.cpSync(path.join(ROOT, 'data', LEARNING), path.join(ws, 'data', LEARNING), { recursive: true })
  const figures = path.join(ROOT, 'public', 'figures', 'materials', LEARNING)
  if (fs.existsSync(figures))
    fs.cpSync(figures, path.join(ws, 'public', 'figures', 'materials', LEARNING), { recursive: true })
  const file = path.join(ws, 'data', LEARNING, 'roadmap.json')
  const plain = (JSON.parse(fs.readFileSync(file, 'utf8')).units as Json[])
    .filter((u) => typeof u.order === 'number' && !HAS_PAREN.test(String(u.term)))
    .sort((a, b) => a.order - b.order)
  if (plain.length < 3) throw new Error('括弧書きを含まない名前の単位が 3 つ無い（仕込みを作れない）')
  pick.withSubtitle = plain[0].order
  pick.parenName = plain[1].order
  pick.plainName = plain[2].order
  plainOrders = [pick.parenName, pick.plainName]
  renameEverywhere(path.join(ws, 'data', LEARNING), String(plain[1].term), `${plain[1].term}${PAREN}`)

  const roadmap = JSON.parse(fs.readFileSync(file, 'utf8'))
  roadmapUnits = roadmap.units
  for (const u of roadmapUnits) delete u.subtitle
  unitOf(pick.withSubtitle).subtitle = SUBTITLE
  fs.writeFileSync(file, JSON.stringify(roadmap, null, 2))

  build = run(BUILD)
  if (build.status === 0) {
    dataset = JSON.parse(fs.readFileSync(path.join(ws, 'data', LEARNING, 'topics.json'), 'utf8')).topics
    const seed = run(SEED)
    if (seed.status !== 0) seedError = `投入の SQL を作れない: ${seed.out}`
    else {
      d1 = await learningD1()
      const db = sqliteOf(d1)
      db.prepare('INSERT INTO users (id, email, name, password_hash, role) VALUES (?, ?, ?, ?, ?)').run(
        USER.id,
        `${USER.id}@example.com`,
        USER.name,
        '-',
        USER.role,
      )
      try {
        db.exec(fs.readFileSync(path.join(ws, 'data', LEARNING, 'seed.sql'), 'utf8'))
      } catch (e) {
        seedError = `投入の SQL を流せない: ${String(e)}`
      }
    }
  }
})

afterAll(() => {
  if (ws) fs.rmSync(ws, { recursive: true, force: true })
})

const expectBuilt = () => expect(build.status, `組み立てが終了 0 で終わらない:\n${build.out}`).toBe(0)

describe('投入データの組み立て（UC-009）', () => {
  // @covers REQ-414#subtitle-carried-apart
  it('ロードマップのデータで副題を持つ単位は、投入データでも名前と副題がそれぞれ元の文字のまま分かれて入る', () => {
    expectBuilt()
    const u = unitOf(pick.withSubtitle)
    const t = datasetOf(u.term)
    expect(t.subtitle, '副題が元の文字のまま入っていない').toBe(SUBTITLE)
    expect(String(t.term), '名前に副題が混ざっている').not.toContain(SUBTITLE)
  })

  // @covers REQ-414#no-subtitle-none
  it('副題を持たない単位は、投入データで副題を持たず、名前も元の文字のまま入る（括弧書きを含む名前も切り出さない）', () => {
    expectBuilt()
    expect(unitOf(pick.parenName).term, '仕込み: 括弧書きを含む名前に書き換えられていない').toMatch(HAS_PAREN)
    expect(unitOf(pick.plainName).term, '仕込み: 括弧書きを含まない名前の単位でない').not.toMatch(HAS_PAREN)
    for (const order of plainOrders) {
      const t = datasetOf(unitOf(order).term)
      expect(t.subtitle ?? null, `学ぶ順 ${order} の副題を持たない単位に副題が付いている`).toBeNull()
    }
  })
})

async function get(p: string) {
  if (!d1) throw new Error(`応答を叩く前の投入ができていない（この検査は空振りになる）: ${build.out}\n${seedError}`)
  if (seedError) throw new Error(seedError)
  const token = await issueToken(SECRET, USER)
  const res = await app.request(
    p,
    { headers: { Authorization: `Bearer ${token}` } },
    { EXAM: LEARNING, JWT_SECRET: SECRET, DB: d1 } as unknown as Bindings,
  )
  const text = await res.text()
  expect(res.status, `${p} が 200 でない: ${text}`).toBe(200)
  return JSON.parse(text) as Json
}

async function listed(term: string) {
  const body = await get('/api/topics')
  const t = (body.topics as Json[]).filter((x) => x.term === term)
  expect(t, `論点の並びに名前「${term}」の単位がちょうど 1 つない`).toHaveLength(1)
  return t[0]
}

describe('副題を分けて返す（UC-009）', () => {
  // @covers REQ-413#list-name-and-subtitle-apart
  it('論点の並びで、副題が投入された単位は term が名前だけ、subtitle がその副題として返る', async () => {
    const u = unitOf(pick.withSubtitle)
    const t = await listed(u.term)
    expect(t).toHaveProperty('subtitle', SUBTITLE)
  })

  // @covers REQ-413#list-no-subtitle-null
  it('論点の並びで、副題が投入されていない単位は subtitle が null で、term は名前のまま返る', async () => {
    for (const order of plainOrders) {
      const t = await listed(unitOf(order).term)
      expect(t, `学ぶ順 ${order}: 副題が無いことが subtitle: null として返っていない`).toHaveProperty('subtitle', null)
    }
  })

  // @covers REQ-413#detail-name-and-subtitle-apart
  it('論点の教材で、副題が投入された論点は term が名前だけ、subtitle がその副題として返る', async () => {
    const u = unitOf(pick.withSubtitle)
    const id = (await listed(u.term)).id
    const body = await get(`/api/topics/${id}`)
    expect(body.topic.term, '名前が名前だけになっていない').toBe(u.term)
    expect(body.topic).toHaveProperty('subtitle', SUBTITLE)
  })

  // @covers REQ-413#detail-no-subtitle-null
  it('論点の教材で、副題が投入されていない論点は subtitle が null で、term は名前のまま返る', async () => {
    for (const order of plainOrders) {
      const u = unitOf(order)
      const id = (await listed(u.term)).id
      const body = await get(`/api/topics/${id}`)
      expect(body.topic.term).toBe(u.term)
      expect(body.topic, `学ぶ順 ${order}: 副題が無いことが subtitle: null として返っていない`).toHaveProperty('subtitle', null)
    }
  })
})
