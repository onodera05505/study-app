import { readdirSync, readFileSync } from 'node:fs'
import { DatabaseSync, type StatementSync } from 'node:sqlite'

export type { DatabaseSync }

type Param = string | number | bigint | null | Uint8Array

const toParam = (value: unknown): Param => {
  if (value === undefined || value === null) return null
  if (typeof value === 'boolean') return value ? 1 : 0
  if (value instanceof Date) return value.getTime()
  if (typeof value === 'string' || typeof value === 'number' || typeof value === 'bigint' || value instanceof Uint8Array) return value
  return String(value)
}

const meta = (db: DatabaseSync) => {
  const row = db.prepare('select changes() as changes, last_insert_rowid() as last_row_id').get() as { changes: number; last_row_id: number }
  return { changes: row.changes, last_row_id: row.last_row_id, duration: 0, rows_read: 0, rows_written: 0, size_after: 0, changed_db: row.changes > 0 }
}

class SqliteStatement {
  constructor(
    private readonly db: DatabaseSync,
    private readonly sql: string,
    private readonly params: Param[] = [],
  ) {}

  bind(...values: unknown[]) {
    return new SqliteStatement(this.db, this.sql, values.map(toParam))
  }

  private statement(): StatementSync {
    return this.db.prepare(this.sql)
  }

  async first<T = Record<string, unknown>>(column?: string): Promise<T | null> {
    const row = (this.statement().get(...this.params) as Record<string, unknown> | undefined) ?? null
    if (row === null) return null
    if (column === undefined) return row as T
    return (row[column] as T) ?? null
  }

  async all<T = Record<string, unknown>>() {
    const results = this.statement().all(...this.params) as T[]
    return { results, success: true as const, meta: meta(this.db) }
  }

  async run<T = Record<string, unknown>>() {
    return this.all<T>()
  }

  async raw<T = unknown[]>(options?: { columnNames?: boolean }): Promise<T[]> {
    const statement = this.statement()
    statement.setReturnArrays(true)
    const rows = statement.all(...this.params) as unknown as T[]
    if (options?.columnNames) {
      const names = statement.columns().map((column) => column.name) as unknown as T
      return [names, ...rows]
    }
    return rows
  }
}

class SqliteD1 {
  constructor(readonly db: DatabaseSync) {}

  prepare(sql: string) {
    return new SqliteStatement(this.db, sql)
  }

  async batch(statements: SqliteStatement[]) {
    this.db.exec('BEGIN')
    try {
      const results = []
      for (const statement of statements) results.push(await statement.all())
      this.db.exec('COMMIT')
      return results
    } catch (error) {
      this.db.exec('ROLLBACK')
      throw error
    }
  }

  async exec(sql: string) {
    this.db.exec(sql)
    return { count: 0, duration: 0 }
  }

  async dump(): Promise<ArrayBuffer> {
    throw new Error('dump は偽の D1 では使えない')
  }
}

const applyMigrations = (db: DatabaseSync, dir: URL) => {
  const files = readdirSync(dir).filter((name) => name.endsWith('.sql')).sort()
  for (const file of files) {
    const statements = readFileSync(new URL(file, dir), 'utf8')
      .split(/-->\s*statement-breakpoint/)
      .map((statement) => statement.trim())
      .filter((statement) => statement.length > 0)
    for (const statement of statements) db.exec(statement)
  }
}

const openD1 = async (migrationsDir: URL): Promise<D1Database> => {
  const db = new DatabaseSync(':memory:')
  applyMigrations(db, migrationsDir)
  return new SqliteD1(db) as unknown as D1Database
}

export const portalD1 = () => openD1(new URL('../../portal/migrations/', import.meta.url))

export const learningD1 = () => openD1(new URL('../../migrations/', import.meta.url))

export const sqliteOf = (d1: D1Database): DatabaseSync => (d1 as unknown as SqliteD1).db
