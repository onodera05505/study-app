import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import { RECORD_FILE, ROOT, hitsOf, lineOf, placeRecord, recordPlace, removeTemps, runRecorded, sectionsOf } from '../server/UC-035_fixture.local'

afterAll(async () => {
  await removeTemps()
})

describe('UC-035 テストを回して実行の記録を書き出す', () => {
  // @scenario UC-035
  it('運用者がテストを回すと、テストから動いた道具の行と関数が写し元のファイルとして載った実行の記録が、門の読む置き場に書き出される', () => {
    const place = recordPlace()
    const r = runRecorded(place)
    expect(r.status, r.out).toBe(0)
    const report = (JSON.parse(readFileSync(join(ROOT, 'harness.config.json'), 'utf8')) as { coverage: { report: string } }).coverage.report
    const records = placeRecord(place)
    expect(report, `門が読む置き場が ${RECORD_FILE} でない`).toBe(RECORD_FILE)
    expect(records, '実行の記録が書き出されていない').not.toBeNull()
    const py = 'scripts/uc035_tool.py'
    expect(hitsOf(sectionsOf(place, records!, py), lineOf(py, "print('python from copy')")), '写しで動いた道具が写し元として載っていない').toBeGreaterThan(0)
  }, 300_000)
})
