import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import { type ExampleKey, ROOT, contractRun, keyOf, opWith, realExample, removeTemps, runsTestMs, shadowRoot, tailOf, verdictOf } from './UC-033_fixture.local'

const ENTRY = ['UC-015', 'openDeploymentEntry'] as const
const entry = (name: string): ExampleKey => ({ uc: ENTRY[0], operation: ENTRY[1], case: name })

const deploymentUrl = (key: string): string => {
  const url =
    key === '_portal'
      ? String((JSON.parse(readFileSync(join(ROOT, 'scripts', 'pages_projects.json'), 'utf8')) as { _portal: { url: string } })._portal.url)
      : execFileSync('python3', [join(ROOT, 'scripts', 'targets.py'), 'url', key], { cwd: ROOT, encoding: 'utf8' }).trim()
  return url.replace(/\/+$/, '')
}

const toolSkipping = (drop: string): string => `#!/bin/bash
# 影の根の道具（UC-033 のテスト）: 本物の確かめを回すが、決めた URL の要求だけは配備へ送らず、手元で応答をこしらえる
shim="$(mktemp -d)"
next="$(command -v curl)"
cat > "$shim/curl" <<SHIM
#!/bin/bash
for a in "\\$@"; do
  case "\\$a" in http://*|https://*)
    u="\\\${a%%\\\\?*}"; while [ "\\\${u%/}" != "\\$u" ]; do u="\\\${u%/}"; done
    if [ -n "${drop}" ] && [ "\\$u" = "${drop}" ]; then TC_FAKE_LOG=/dev/null TC_FAKE_RULES=/dev/null exec "$next" "\\$@"; fi ;;
  esac
done
exec "$next" "\\$@"
SHIM
chmod +x "$shim/curl"
PATH="$shim:$PATH" bash "${join(ROOT, 'scripts', 'check_sso_prod.sh')}" "$@"
code=$?
rm -rf "$shim"
exit $code
`

const runEntry = (names: string[], drop: string) => {
  const root = shadowRoot({
    contracts: [{ uc: ENTRY[0], operations: { [ENTRY[1]]: opWith(...ENTRY, Object.fromEntries(names.map((n) => [n, realExample(...ENTRY, n)]))) } }],
    tools: { 'check_sso_prod.sh': toolSkipping(drop) },
  })
  return contractRun(['--root', root, '--json'])
}

afterAll(async () => {
  await removeTemps()
})

describe('UC-033 確定した契約の実例を実装に当て、契約どおりに応えない版を見つける', () => {
  describe('REQ-567 成功例では実装の応答が例の応答を含むときだけ通る（外の相手を呼ぶ操作）', () => {
    // @covers REQ-567#success-shape
    it('本番の確かめの道具が入口の画面を成す経路をすべて開けば、開けた経路の成功例は通る（包んだだけの道具で）', async () => {
      const names = ['ok', 'okPortalScript', 'okPortalStyle', 'okLearning']
      const run = await runEntry(names, '')
      expect(run.results, `--json の結果が読めない（終了 ${run.code}）:\n${tailOf(run)}`).not.toBeNull()
      for (const name of names) expect(verdictOf(run, entry(name))?.verdict, `${keyOf(entry(name))}:\n${tailOf(run)}`).toBe('pass')
      expect(run.code, tailOf(run)).toBe(0)
    }, runsTestMs())
  })

  describe('REQ-568 合わない・不備・渡せない実例があれば、その実例を挙げて失敗で終える', () => {
    for (const { name, deployment, path, what } of [
      { name: 'okPortalStyle', deployment: '_portal', path: '/style.css', what: 'まなびばの入口の /style.css' },
      { name: 'okLearning', deployment: 'ip', path: '', what: '学び側の入口の /' },
    ]) {
      // @covers REQ-568#unreachable
      it(`本番の確かめの道具が ${what} を開かなければ、その経路の成功例は通らず、失敗で終える`, async () => {
        const run = await runEntry([name], `${deploymentUrl(deployment)}${path}`)
        expect(verdictOf(run, entry(name))?.verdict, `経路を開かない道具で ${keyOf(entry(name))} が通った:\n${tailOf(run)}`).not.toBe('pass')
        expect(run.code, `経路を開かない道具で通った:\n${tailOf(run)}`).not.toBe(0)
        expect(run.code, '止められて終わった').not.toBe(-1)
        expect(verdictOf(run, entry(name))?.verdict, `通らなかった ${keyOf(entry(name))} が失敗として挙がっていない:\n${tailOf(run)}`).toBe('fail')
      }, runsTestMs())
    }
  })
})
