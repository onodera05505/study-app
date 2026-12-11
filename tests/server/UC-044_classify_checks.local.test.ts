import { spawnSync } from 'node:child_process'
import { afterAll, describe, expect, it, vi } from 'vitest'
import {
  IGNORED_SETTINGS,
  INDIRECT_TEST,
  LOCAL_UC,
  STORAGE_USE,
  PORTABLE_UC,
  type Run,
  type Shadow44,
  classifyChecks,
  ucId,
  groupsOf,
  makeShadow,
  outOf,
  probeTest,
  ran,
  removeTemps,
  runPortableChecks,
} from './UC-044_fixture.local'

/** UC-044 検査の振り分けを確かめる道具の境界（classifyChecks ＝ `scripts/classify_checks.*`）と、名前と中身の食い違いで止まること
 *  （REQ-679。手元に依らない検査 runPortableChecks ＝ `scripts/run_portable_checks.*` でも見る）。入口の引き方と影の根は UC-044_fixture.local.ts。
 *  振り分けは、名前を含む行が置かれた組（用語集の語「手元だけ」「手元に依らない」。読み方は groupsOf）で読む。
 *  食い違いは、終了の状態と、挙げた物の名前が出力に出ることで見る（文言は照らさない）。 */

vi.setConfig({ testTimeout: 600_000 })

afterAll(async () => {
  await removeTemps()
})

const base = (rel: string) => rel.split('/').pop() ?? rel
const group = (r: Run, name: string) => [...groupsOf(r.out, name)]

/** 振り分けが通って、name がちょうど g の組にだけ出る。 */
function expectIn(r: Run, name: string, g: 'local' | 'portable') {
  expect(r.status, outOf(r)).toBe(0)
  expect(group(r, name), `「${name}」の組\n${outOf(r)}`).toEqual([g])
}

/** 失敗で終え、names をすべて挙げる。 */
function expectFailedNaming(r: Run, ...names: string[]) {
  expect(r.status, outOf(r)).toBe(1)
  for (const n of names) expect(r.out, `「${n}」を挙げていない\n${outOf(r)}`).toContain(n)
}

/** 手元の物を使うのに、手元の物の土台の名前を持たない土台（中身は関数の中にあり、読み込んでも何も起こさない）。 */
const unnamedFixture = (body: string) => `import { spawnSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'

export function useLocal(root: string): unknown {
  void spawnSync, existsSync, readFileSync, homedir, join, root
  ${body}
}
`
/** 土台 fixture を読み込む、手元に依らない名前のテスト（土台を土台として使う形にする）。 */
const userOf = (fixture: string, mark: string) => probeTest(mark, { imports: [`import { useLocal } from './${base(fixture).replace(/\.ts$/, '')}'`, 'void useLocal'] })

/** 影の根の、無視されない未追跡のファイル・git が無視するファイル・追跡するファイル（根からの相対）。 */
const UNTRACKED = 'data/x/untracked.json'
const IGNORED = 'data/x/seed.sql'
const TRACKED = 'scripts/check_docs.py'
/** パスを、置き場の名前ごとの文字列にしてパスを組む関数の引数に並べた書き方（'data', 'x', 'seed.sql'）。 */
const splitArgs = (rel: string) => rel.split('/').map((p) => `'${p}'`).join(', ')

const gitIn = (s: Shadow44, args: string[]) =>
  spawnSync('git', args, { cwd: s.root, encoding: 'utf8', env: { ...process.env, GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1' } })
const gitTracked = (s: Shadow44, rel: string) => gitIn(s, ['ls-files', '--error-unmatch', '--', rel]).status === 0
const gitIgnored = (s: Shadow44, rel: string) => gitIn(s, ['check-ignore', '-q', '--', rel]).status === 0
/** 仕込み: UNTRACKED は追跡も無視もされず、IGNORED は無視される（置いたときだけ見る）。 */
function expectUntrackedSetup(s: Shadow44) {
  expect(gitTracked(s, UNTRACKED) || gitIgnored(s, UNTRACKED), `仕込み: ${UNTRACKED} は追跡も無視もされない`).toBe(false)
  expect(gitIgnored(s, IGNORED), `仕込み: ${IGNORED} は git が無視する`).toBe(true)
  expect(gitTracked(s, IGNORED), `仕込み: ${IGNORED} は追跡しない`).toBe(false)
}

/** 手元の物を使う形（形の名前 → 関数の中身）。囲い・手元の配備・手元の保存先・家の置き場・追跡しないファイル・UC を絞らない契約の実例の確かめ。 */
const ADAPTER_USES: [string, string][] = [
  ['sandbox', "return spawnSync('sandbox-exec', ['-p', '(version 1)(allow default)', 'true'])"],
  ['deploy', "return spawnSync('npx', ['wrangler', 'dev', '--port', '8799'])"],
  ['storage', STORAGE_USE],
  ['home', "return readFileSync(join(homedir(), '.claude/brain/INDEX.md'), 'utf8')"],
  ['untracked', `return readFileSync(join(root, '${UNTRACKED}'), 'utf8')`],
  ['allcases', "return spawnSync('npm', ['run', 'contract-run', '--', '--json'], { cwd: root })"],
]
/** 受け渡し役のファイルの中身（uc を渡すと受け持ち、渡さないと共通の部品）。手元の物は関数の中で、土台を通さずに使う。 */
const adapterFile = (body: string, uc?: string) =>
  `${unnamedFixture(body)}${uc ? `\nimport { defineHandler } from '../kit/protocol'\n\nexport default defineHandler({ uc: '${uc}', operations: {} })\n` : ''}`

const namingTest = (mark: string, names: string[], imports: string[] = []) =>
  probeTest(mark, { imports: [...imports, `const named = [${names.join(', ')}]`, 'void named'] })
const LOCAL_IMPORT = ["import { PROBE } from './probe_fixture.local'", 'void PROBE']
const quoted = (rel: string) => `'${rel}'`

const ROOT_UNTRACKED_FILE = 'probe_root.sql'
const ROOT_UNTRACKED_DIR = 'probe_rootdir'
const ROOT_IGNORED_FILE = '.dev.vars'
const ROOT_IGNORED_DIR = 'venv'
const bareFixture = (name: string) => unnamedFixture(`return existsSync('${name}')`)

describe('UC-044 手元に依らない検査を共有の置き場で回し、手元に依る検査を手元の入口に受け持たせる', () => {
  describe('検査の振り分けは、手元の物の土台を直にか間接に読み込む物を手元だけに、ほかを手元に依らない物に分ける（REQ-678）', () => {
    // @covers REQ-678#direct-import-local
    it('手元の物の土台を直に読み込むテストのファイルは、手元だけに分ける', () => {
      const s = makeShadow()
      expectIn(classifyChecks(s), base(s.localTest), 'local')
    })

    // @covers REQ-678#indirect-import-local
    it('手元の物の土台を読み込む別の土台を通して読み込むテストのファイルは、手元だけに分ける', () => {
      const s = makeShadow({ indirect: true })
      expectIn(classifyChecks(s), base(INDIRECT_TEST), 'local')
    })

    // @covers REQ-678#no-local-portable
    it('手元の物の土台を読み込まないテストのファイルは、手元に依らない物に分ける', () => {
      const s = makeShadow()
      expectIn(classifyChecks(s), base(s.portableTest), 'portable')
    })

    // @covers REQ-678#handler-local
    it('手元の物の土台を読み込む受け持ちの UC は、手元だけに分ける', () => {
      const s = makeShadow()
      expectIn(classifyChecks(s), LOCAL_UC, 'local')
    })

    // @covers REQ-678#each-once
    it('どのテストのファイルと受け持ちも、2 つのどちらか一方にだけ現れ、漏れが無い', () => {
      const s = makeShadow({ indirect: true })
      const r = classifyChecks(s)
      expect(r.status, outOf(r)).toBe(0)
      for (const name of [s.localTest, s.portableTest, INDIRECT_TEST].map(base).concat([LOCAL_UC, PORTABLE_UC]))
        expect(group(r, name).length, `「${name}」が出る組の数\n${outOf(r)}`).toBe(1)
    })
  })

  describe('テストのファイルと土台の名前が、読み込む物・使う物と食い違えば、すべて挙げて、どのテストも回さずに失敗で終える（REQ-679）', () => {
    // @covers REQ-679#local-import-unnamed
    it('手元の物の土台を読み込むのに手元だけの名前を持たないテストのファイルを挙げて失敗で終える', () => {
      const name = 'tests/server/probe_unnamed.test.ts'
      const s = makeShadow({ files: { [name]: probeTest('unnamed', { imports: ["import { PROBE } from './probe_fixture.local'", 'void PROBE'] }) } })
      expectFailedNaming(classifyChecks(s), base(name))
    })

    // @covers REQ-679#local-name-no-import
    it('手元だけの名前を持つのに手元の物の土台を読み込まないテストのファイルを挙げて失敗で終える', () => {
      const name = 'tests/server/probe_nolocal.local.test.ts'
      const s = makeShadow({ files: { [name]: probeTest('nolocal') } })
      expectFailedNaming(classifyChecks(s), base(name))
    })

    // @covers REQ-679#test-names-untracked-directly
    it('土台を通さずにリポジトリが追跡しないファイルを名指すテストのファイルを、手元だけの名前と手元の物の土台の読み込みの有無によらず挙げて失敗で終える', () => {
      const names = {
        'tests/server/probe_direct_ignored.local.test.ts': namingTest('direct-ignored', [quoted(IGNORED)], LOCAL_IMPORT),
        'tests/server/probe_direct_untracked.local.test.ts': namingTest('direct-untracked', [quoted(UNTRACKED)], LOCAL_IMPORT),
        'tests/server/probe_plain_ignored.test.ts': namingTest('plain-ignored', [quoted(IGNORED)]),
        'tests/server/probe_plain_untracked.test.ts': namingTest('plain-untracked', [quoted(UNTRACKED)]),
      }
      const s = makeShadow({ files: names, untracked: { [UNTRACKED]: '{}\n', [IGNORED]: '{}\n' } })
      expectUntrackedSetup(s)
      expectFailedNaming(classifyChecks(s), ...Object.keys(names).map(base))
    })

    // @covers REQ-679#test-names-tracked-not-counted
    it('テストのファイルが名指すのが、リポジトリが追跡するファイルと、宣言した依存・原本 harness の置き場の下の物だけなら、そのテストのファイルを挙げない', () => {
      const test = 'tests/server/probe_names_tracked.test.ts'
      const named = [TRACKED, 'node_modules/vitest/package.json', '.harness/bin/harness.mjs']
      const exprs = named.flatMap((rel) => [quoted(rel), `join(${splitArgs(rel)})`])
      const s = makeShadow({ files: { [test]: namingTest('names-tracked', exprs, ["import { join } from 'node:path'"]) } })
      expect(gitTracked(s, TRACKED), `仕込み: ${TRACKED} を追跡している`).toBe(true)
      expectIn(classifyChecks(s), base(test), 'portable')
    })

    // @covers REQ-679#sandbox-fixture-unnamed
    it('macOS の囲いを起こすのに手元の物の土台の名前を持たない土台を挙げて失敗で終える', () => {
      const fixture = 'tests/server/probe_sandbox_fixture.ts'
      const s = makeShadow({
        files: {
          [fixture]: unnamedFixture("return spawnSync('sandbox-exec', ['-p', '(version 1)(allow default)', 'true'])"),
          'tests/server/probe_sandbox.test.ts': userOf(fixture, 'sandbox'),
        },
      })
      expectFailedNaming(classifyChecks(s), base(fixture))
    })

    // @covers REQ-679#local-deploy-fixture-unnamed
    it('手元の配備を起こすか手元の保存先を読むのに手元の物の土台の名前を持たない土台を挙げて失敗で終える', () => {
      const deploy = 'tests/server/probe_deploy_fixture.ts'
      const storage = 'tests/server/probe_storage_fixture.ts'
      const s = makeShadow({
        files: {
          [deploy]: unnamedFixture("return spawnSync('npx', ['wrangler', 'dev', '--port', '8799'])"),
          'tests/server/probe_deploy.test.ts': userOf(deploy, 'deploy'),
          [storage]: unnamedFixture(STORAGE_USE),
          'tests/server/probe_storage.test.ts': userOf(storage, 'storage'),
        },
      })
      expectFailedNaming(classifyChecks(s), base(deploy), base(storage))
    })

    // @covers REQ-679#untracked-fixture-unnamed
    it('リポジトリが追跡しないファイルを名指すのに手元の物の土台の名前を持たない土台を挙げて失敗で終える', () => {
      const home = 'tests/server/probe_home_fixture.ts'
      const ignored = 'tests/server/probe_ignored_fixture.ts'
      const untracked = 'tests/server/probe_untracked_fixture.ts'
      const s = makeShadow({
        files: {
          [home]: unnamedFixture("return readFileSync(join(homedir(), '.claude/brain/INDEX.md'), 'utf8')"),
          'tests/server/probe_home.test.ts': userOf(home, 'home'),
          [ignored]: unnamedFixture(`return readFileSync(join(root, '${IGNORED_SETTINGS}'), 'utf8')`),
          'tests/server/probe_ignored.test.ts': userOf(ignored, 'ignored'),
          [untracked]: unnamedFixture(`return readFileSync(join(root, '${UNTRACKED}'), 'utf8')`),
          'tests/server/probe_untracked.test.ts': userOf(untracked, 'untracked'),
        },
        untracked: { [UNTRACKED]: '{}\n', [IGNORED]: '{}\n', [IGNORED_SETTINGS]: '{}\n' },
      })
      expectUntrackedSetup(s)
      expect(gitIgnored(s, IGNORED_SETTINGS), `仕込み: ${IGNORED_SETTINGS} は git が無視する`).toBe(true)
      expectFailedNaming(classifyChecks(s), base(home), base(ignored), base(untracked))
    })

    // @covers REQ-679#split-path-fixture-unnamed
    it('パスを組む関数に置き場の名前を別々の文字列で渡して、リポジトリが追跡しないファイルを名指すのに手元の物の土台の名前を持たない土台を挙げて失敗で終える', () => {
      const ignored = 'tests/server/probe_split_ignored_fixture.ts'
      const untracked = 'tests/server/probe_split_untracked_fixture.ts'
      const s = makeShadow({
        files: {
          [ignored]: unnamedFixture(`return readFileSync(join(root, ${splitArgs(IGNORED)}), 'utf8')`),
          'tests/server/probe_split_ignored.test.ts': userOf(ignored, 'split-ignored'),
          [untracked]: unnamedFixture(`return readFileSync(join(root, ${splitArgs(UNTRACKED)}), 'utf8')`),
          'tests/server/probe_split_untracked.test.ts': userOf(untracked, 'split-untracked'),
        },
        untracked: { [UNTRACKED]: '{}\n', [IGNORED]: '{}\n' },
      })
      expectUntrackedSetup(s)
      expectFailedNaming(classifyChecks(s), base(ignored), base(untracked))
    })

    // @covers REQ-679#bare-name-fixture-unnamed
    it('/ を含まない 1 つの文字列で、リポジトリの根の直下にある追跡しない物を名指すのに手元の物の土台の名前を持たない土台を挙げて失敗で終える', () => {
      const fixtures: Record<string, string> = {}
      const named: string[] = []
      const bareNames = [ROOT_UNTRACKED_FILE, ROOT_UNTRACKED_DIR, ROOT_IGNORED_FILE, ROOT_IGNORED_DIR]
      bareNames.forEach((name, i) => {
        const fixture = `tests/server/probe_bare_${i}_fixture.ts`
        fixtures[fixture] = bareFixture(name)
        fixtures[`tests/server/probe_bare_${i}.test.ts`] = userOf(fixture, `bare-${i}`)
        named.push(base(fixture))
      })
      const s = makeShadow({
        files: fixtures,
        untracked: {
          [ROOT_UNTRACKED_FILE]: 'x\n',
          [`${ROOT_UNTRACKED_DIR}/a.json`]: '{}\n',
          [ROOT_IGNORED_FILE]: 'X=1\n',
          [`${ROOT_IGNORED_DIR}/a.txt`]: 'x\n',
        },
      })
      for (const name of [ROOT_UNTRACKED_FILE, ROOT_UNTRACKED_DIR])
        expect(gitTracked(s, name) || gitIgnored(s, name), `仕込み: ${name} は追跡も無視もされない`).toBe(false)
      for (const name of [ROOT_IGNORED_FILE, ROOT_IGNORED_DIR]) expect(gitIgnored(s, name), `仕込み: ${name} は git が無視する`).toBe(true)
      expectFailedNaming(classifyChecks(s), ...named)
    })

    // @covers REQ-679#bare-name-not-untracked-not-counted
    it('/ を含まない 1 つの文字列が、リポジトリの根の直下の追跡する物の名前か、根の直下に無い名前なら、手元の物を使うとは数えず、その土台を挙げない', () => {
      const fixture = 'tests/server/probe_bare_counted_fixture.ts'
      const test = 'tests/server/probe_bare_counted.test.ts'
      const names = ['package.json', 'scripts', base(UNTRACKED), 'probe_nowhere']
      const body = `return ${names.map((n) => `existsSync('${n}')`).join(' && ')}`
      const s = makeShadow({
        files: { [fixture]: unnamedFixture(body), [test]: userOf(fixture, 'bare-counted'), 'data/x/tracked.json': '{}\n' },
        untracked: { [UNTRACKED]: '{}\n' },
      })
      for (const name of ['package.json', 'scripts', 'data']) expect(gitTracked(s, name), `仕込み: ${name} を追跡している`).toBe(true)
      expectIn(classifyChecks(s), base(test), 'portable')
    })

    // @covers REQ-679#tracked-or-provided-not-counted
    it('土台が名指すのが、リポジトリが追跡するファイルと、宣言した依存・原本 harness の置き場の下の物だけなら、手元の物を使うとは数えず、その土台を挙げない', () => {
      const fixture = 'tests/server/probe_provided_fixture.ts'
      const test = 'tests/server/probe_provided.test.ts'
      const named = [TRACKED, 'node_modules/vitest/package.json', '.harness/bin/harness.mjs']
      const body = named.flatMap((rel) => [`existsSync(join(root, '${rel}'))`, `existsSync(join(root, ${splitArgs(rel)}))`]).join(' && ')
      const s = makeShadow({ files: { [fixture]: unnamedFixture(`return ${body}`), [test]: userOf(fixture, 'provided') } })
      expect(gitTracked(s, TRACKED), `仕込み: ${TRACKED} を追跡している`).toBe(true)
      const r = classifyChecks(s)
      expectIn(r, base(test), 'portable')
    })

    // @covers REQ-679#all-cases-fixture-unnamed
    it('契約の実例の確かめを UC を絞らずに起こすのに手元の物の土台の名前を持たない土台を挙げて失敗で終える', () => {
      const fixture = 'tests/server/probe_allcases_fixture.ts'
      const s = makeShadow({
        files: {
          [fixture]: unnamedFixture("return spawnSync('npm', ['run', 'contract-run', '--', '--json'], { cwd: root })"),
          'tests/server/probe_allcases.test.ts': userOf(fixture, 'allcases'),
        },
      })
      expectFailedNaming(classifyChecks(s), base(fixture))
    })

    // @covers REQ-679#adapter-direct-local-use
    it('契約の受け渡し役のファイル（受け持ちか共通の部品）が、手元の物の土台を通さずに手元の物を使うと、そのファイルを挙げて失敗で終える', () => {
      const files: Record<string, string> = {}
      const named: string[] = []
      ADAPTER_USES.forEach(([form, body], i) => {
        const uc = ucId(981 + i)
        files[`scripts/contract_adapter/handlers/${uc}.ts`] = adapterFile(body, uc)
        files[`scripts/contract_adapter/kit/probe_kit_${form}.ts`] = adapterFile(body)
        named.push(uc, `probe_kit_${form}`)
      })
      const s = makeShadow({ files, untracked: { [UNTRACKED]: '{}\n' } })
      expectUntrackedSetup(s)
      expectFailedNaming(classifyChecks(s), ...named)
    })

    // @covers REQ-679#all-listed-none-ran
    it('食い違いが 2 つの種類にあると両方を挙げ、手元に依らない検査を回すときもどのテストも回さない', () => {
      const test = 'tests/server/probe_unnamed.test.ts'
      const fixture = 'tests/server/probe_sandbox_fixture.ts'
      const s: Shadow44 = makeShadow({
        files: {
          [test]: probeTest('unnamed', { imports: ["import { PROBE } from './probe_fixture.local'", 'void PROBE'] }),
          [fixture]: unnamedFixture("return spawnSync('sandbox-exec', ['-p', '(version 1)(allow default)', 'true'])"),
          'tests/server/probe_sandbox.test.ts': userOf(fixture, 'sandbox'),
        },
      })
      const r = runPortableChecks(s)
      expectFailedNaming(r, base(test), base(fixture))
      for (const mark of ['portable', 'local', 'local-fixture', 'unnamed', 'sandbox']) expect(ran(s, mark), `テスト（${mark}）が回った`).toBe(false)
    })
  })
})
