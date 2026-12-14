import { describe, expect, it } from 'vitest'
import app from '../../src/server/index'
import type { Bindings } from '../../src/server/lib/db'
import { issueToken } from '../../src/server/lib/auth'

type Row = Record<string, unknown>
type Table = { match: RegExp; rows: Row[] }

function selectNames(sql: string): string[] {
  const head = /\bselect\b([\s\S]*?)\bfrom\b/i.exec(sql)
  if (!head) return []
  const items: string[] = []
  let depth = 0
  let cur = ''
  for (const ch of head[1]) {
    if (ch === '(') depth++
    if (ch === ')') depth--
    if (ch === ',' && depth === 0) {
      items.push(cur)
      cur = ''
    } else cur += ch
  }
  items.push(cur)
  return items.map((item) => {
    const text = item.trim().replace(/^distinct\s+/i, '')
    const alias = /\bas\s+"?(\w+)"?\s*$/i.exec(text)
    if (alias) return alias[1]
    const quoted = [...text.matchAll(/"([^"]+)"/g)].map((m) => m[1])
    if (quoted.length > 0) return quoted[quoted.length - 1]
    const dotted = /(\w+)\s*$/.exec(text)
    return dotted ? dotted[1] : text
  })
}

function conditions(sql: string, params: unknown[]): { column: string; equal: boolean; value: unknown }[] {
  const found: { column: string; equal: boolean; value: unknown }[] = []
  let index = 0
  for (let i = 0; i < sql.length; i++) {
    if (sql[i] !== '?') continue
    const before = sql.slice(Math.max(0, i - 48), i)
    const match = /"?(\w+)"?\s*(=|<>|!=)\s*$/.exec(before)
    if (match) found.push({ column: match[1], equal: match[2] === '=', value: params[index] })
    index++
  }
  return found
}

function fakeD1(tables: Table[], executed: string[] = []) {
  const rowsFor = (sql: string, params: unknown[]) => {
    const rows = tables.find((t) => t.match.test(sql))?.rows ?? []
    const where = conditions(sql, params)
    return rows.filter((row) =>
      where.every(({ column, equal, value }) => {
        if (!(column in row)) return true
        const same = String(row[column]) === String(value)
        return equal ? same : !same
      }),
    )
  }
  const prepare = (sql: string) => {
    let params: unknown[] = []
    const stmt = {
      sql,
      bind: (...bound: unknown[]) => {
        params = bound
        return stmt
      },
      run: async () => {
        executed.push(sql)
        return { success: true, results: [], meta: {} }
      },
      all: async () => ({ success: true, results: rowsFor(sql, params), meta: {} }),
      first: async () => rowsFor(sql, params)[0] ?? null,
      raw: async () => {
        const names = selectNames(sql)
        return rowsFor(sql, params).map((row) => names.map((name) => (name in row ? row[name] : null)))
      },
    }
    return stmt
  }
  const batch = async (stmts: { sql: string; run: () => Promise<unknown>; all: () => Promise<unknown> }[]) => {
    const out: unknown[] = []
    for (const s of stmts) out.push(/^\s*(select|with)\b/i.test(s.sql) ? await s.all() : await s.run())
    return out
  }
  return { prepare, batch, exec: async () => ({ count: 0, duration: 0 }) }
}

const EXAM_ID = '2024r06'

const question = (n: number): Row => ({
  id: `q-${n}`,
  exam: EXAM_ID,
  examLabel: '令和6年度',
  number: n,
  text: `問${n} の本文`,
  choices: JSON.stringify({ ア: 'a', イ: 'b', ウ: 'c', エ: 'd' }),
  answer: 'ア',
  hasFigure: 0,
  figureDescription: null,
  figureImage: null,
  citation: `出典：令和6年度 ITパスポート試験 問${n}`,
  modified: 0,
  contentKey: `ck-${n}`,
})

const MALFORMED_EXAM_ROWS: Row[] = [
  { ...question(101), exam: '' },
  { ...question(102), exam: '12345' },
]

const TABLES: Table[] = [
  {
    match: /SELECT DISTINCT q\.id/i,
    rows: [...Array.from({ length: 100 }, (_, i) => question(i + 1)), ...MALFORMED_EXAM_ROWS],
  },
  { match: /MAX\(sq\.answered_at\)/i, rows: Array.from({ length: 100 }, (_, i) => question(i + 1)) },
  { match: /SELECT id, content_key AS contentKey/i, rows: [] },
  {
    match: /(progress[\s\S]*status)|(status[\s\S]*progress)/i,
    rows: Array.from({ length: 100 }, (_, i) => question(i + 101)),
  },
  { match: /SELECT term FROM topics/i, rows: [{ term: 'オープンソースソフトウェア' }] },
  { match: /SELECT middle FROM syllabus_items/i, rows: [{ middle: '基礎理論' }] },
]

const SECRET = 'test-secret'
const env = (executed: string[] = []) =>
  ({ EXAM: 'ip', JWT_SECRET: SECRET, DB: fakeD1(TABLES, executed) } as unknown as Bindings)

async function post(path: string, body: unknown, executed: string[] = []) {
  const token = await issueToken(SECRET, { id: 'u-1', name: '検査', role: 'MEMBER' })
  return app.request(
    path,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify(body),
    },
    env(executed),
  )
}

const sessionInserts = (executed: string[]) => executed.filter((sql) => /insert into "sessions"/i.test(sql))

async function expectCreated(body: unknown) {
  const executed: string[] = []
  const res = await post('/api/sessions', body, executed)
  expect(res.status, `形の正しい ${JSON.stringify(body)} が作れない（この検査は空振りになる）`).toBe(201)
  const payload = (await res.json()) as { id?: unknown; questionCount?: unknown }
  expect(typeof payload.id).toBe('string')
  expect(payload.questionCount).toBeGreaterThan(0)
  expect(sessionInserts(executed), `${JSON.stringify(body)} でテストの行が作られていない`).toHaveLength(1)
}

async function expectRejected(body: unknown) {
  const executed: string[] = []
  const res = await post('/api/sessions', body, executed)
  expect(res.status, `${JSON.stringify(body)} が通ってしまう`).toBe(400)
  const payload = (await res.json()) as { error?: unknown; id?: unknown }
  expect(typeof payload.error).toBe('string')
  expect(String(payload.error).length).toBeGreaterThan(0)
  expect(payload.id, `${JSON.stringify(body)} でテストが作られている`).toBeUndefined()
  expect(sessionInserts(executed), `${JSON.stringify(body)} でテストの行が作られている`).toEqual([])
}

describe('POST /api/sessions の入力の検証', () => {
  // @covers REQ-243#size-out-of-range
  it('問題数が 1 未満・100 超なら、同じ種別の形の正しい要求が作れる状態でも 400', async () => {
    await expectCreated({ kind: 'field', field: 'テクノロジ系', size: 20 })
    for (const size of [0, -1, 101, 1000]) {
      await expectRejected({ kind: 'field', field: 'テクノロジ系', size })
    }
  })

  // @covers REQ-243#size-at-bounds
  it('範囲の両端の問題数（1・100）は問題数の形では弾かれず、テストが作られる', async () => {
    for (const size of [1, 100]) {
      await expectCreated({ kind: 'field', field: 'テクノロジ系', size })
    }
  })

  // @covers REQ-243#kind-or-type-malformed
  it('種別が無い・知らない種別・問題数が整数でないときは、同じ種別が作れる状態でも 400', async () => {
    await expectCreated({ kind: 'field', field: 'テクノロジ系', size: 20 })
    await expectCreated({ kind: 'review', size: 20 })
    for (const body of [{}, { kind: 'nope' }, { kind: 'field', field: 'テクノロジ系', size: '20' }]) {
      await expectRejected(body)
    }
  })

  // @covers REQ-243#scope-missing-for-kind
  it('種別に対応する範囲が無いときは、範囲を添えれば作れる状態でも 400（弱点復習に落ちない）', async () => {
    await expectCreated({ kind: 'drill', topicId: 2 })
    await expectCreated({ kind: 'field', field: 'テクノロジ系' })
    await expectCreated({ kind: 'middle', middleNo: 23 })
    await expectCreated({ kind: 'drill', topicId: 9999 })
    await expectCreated({ kind: 'field', field: '当ての無い分野' })
    await expectCreated({ kind: 'review', size: 20 })
    for (const body of [{ kind: 'drill' }, { kind: 'field' }, { kind: 'middle' }]) {
      await expectRejected(body)
    }
  })

  // @covers REQ-243#scope-value-malformed
  it('範囲の値そのものが形を外れる（論点番号・単元番号が 1 未満、分野が空）ときは、形の正しい同じ種別が作れる状態でも 400', async () => {
    await expectCreated({ kind: 'drill', topicId: 2 })
    await expectCreated({ kind: 'middle', middleNo: 23 })
    await expectCreated({ kind: 'field', field: 'テクノロジ系' })
    await expectCreated({ kind: 'drill', topicId: 9999 })
    await expectCreated({ kind: 'middle', middleNo: 9999 })
    for (const body of [
      { kind: 'drill', topicId: 0 },
      { kind: 'drill', topicId: -1 },
      { kind: 'middle', middleNo: 0 },
      { kind: 'field', field: '' },
    ]) {
      await expectRejected(body)
    }
  })
})

describe('POST /api/sessions の入力の検証（模試。UC-008）', () => {
  // @covers REQ-247#size-out-of-range
  it('ランダム構成の問数が 1 未満・100 超なら、形の正しい模試が作れる状態でもテストを作らず 400', async () => {
    await expectCreated({ kind: 'mock', size: 20 })
    for (const size of [0, -1, 101, 1000]) {
      await expectRejected({ kind: 'mock', size })
    }
  })

  // @covers REQ-247#size-at-bounds
  it('ランダム構成の問数が範囲の両端（1・100）なら、問数の形では弾かれずテストが作られる', async () => {
    for (const size of [1, 100]) {
      await expectCreated({ kind: 'mock', size })
    }
  })

  // @covers REQ-247#kind-or-type-malformed
  it('種別が決めの値でない・問数が整数でないときは、形の正しい模試が作れる状態でもテストを作らず 400', async () => {
    await expectCreated({ kind: 'mock', size: 20 })
    for (const body of [
      { kind: 'mocks', size: 20 },
      { kind: 'mock', size: '20' },
      { kind: 'mock', size: 20.5 },
      { kind: 'mock', size: null },
    ]) {
      await expectRejected(body)
    }
  })

  // @covers REQ-247#exam-malformed
  it('回の指定が空の ID・文字列でない値のときは、その値で 1 問は引ける状態でもテストを作らず 400', async () => {
    await expectCreated({ kind: 'mock', exam: EXAM_ID })
    await expectCreated({ kind: 'mock', exam: '12345' })
    for (const body of [{ kind: 'mock', exam: '' }, { kind: 'mock', exam: 12345 }]) {
      await expectRejected(body)
    }
  })
})
