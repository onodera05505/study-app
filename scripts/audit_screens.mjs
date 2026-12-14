#!/usr/bin/env node
import { chromium } from 'playwright'
import { mkdirSync, readFileSync, readdirSync, writeFileSync, rmSync, existsSync } from 'node:fs'
import { basename, dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { buildFixtures, apiCall, fieldOf, toolErrorLine, UnreadableAnswer } from './audit_fixtures.mjs'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const AXE_PATH = join(ROOT, 'node_modules/axe-core/axe.min.js')
const TOKEN_KEY = 'study-app.token'

const argv = process.argv.slice(2)
const arg = (n, d) => {
  const i = argv.indexOf(n)
  return i >= 0 && argv[i + 1] ? argv[i + 1] : d
}
const has = (n) => argv.includes(n)

const EXAM = arg('--exam', 'ip')
const BASE = arg('--base', 'http://127.0.0.1:8787')
const SCRATCH =
  process.env.AUDIT_SCRATCH ||
  '/private/tmp/claude-501/-Users-yudai-develop-study-app/4c49c2b4-5303-447b-963c-f8403d8e6121/scratchpad'
const OUT = resolve(arg('--out', join(SCRATCH, 'audit', EXAM)))
const LIMIT = Number(arg('--limit', '0')) || 0
const CONCURRENCY = Number(arg('--concurrency', '4'))

const WIDTHS = [
  { w: 375, h: 812, label: '375' },
  { w: 768, h: 1024, label: '768' },
  { w: 1280, h: 800, label: '1280' },
]
const SCHEMES = ['light', 'dark']


async function allTopics(token) {
  const listOf = async (path, key) => fieldOf(await apiCall(BASE, path, { token }), key, 'list', 'GET', path)
  const cats = await listOf('/categories', 'categories')
  const seen = new Set()
  const out = []
  for (const c of cats) {
    const rows = await listOf(`/topics?middleNo=${c.middleNo}&limit=500`, 'topics')
    for (const t of rows) if (!seen.has(t.id)) (seen.add(t.id), out.push(t))
  }
  return out.sort((a, b) => b.questionCount - a.questionCount)
}

async function pickTopics(token) {
  const all = await allTopics(token)

  const details = []
  const queue = [...all]
  await Promise.all(
    Array.from({ length: 10 }, async () => {
      for (;;) {
        const t = queue.shift()
        if (!t) return
        try {
          const d = await apiCall(BASE, `/topics/${t.id}`, { token })
          if (d && d.topic && Array.isArray(d.questions)) details.push(d)
        } catch {
        }
      }
    }),
  )

  const isTable = (s) => !!s && /^\s*\|/m.test(s)
  const scored = details.map((d) => {
    const body = `${d.topic.explanation ?? ''}\n${d.topic.detail ?? ''}`
    return {
      id: d.topic.id,
      term: d.topic.term,
      middleNo: d.topic.middleNo,
      bodyLen: body.length,
      terms: (body.match(/\[\[/g) ?? []).length,
      figures: d.questions.filter((q) => q.figureImage).length,
      tables: d.questions.filter((q) => isTable(q.figureDescription)).length + (isTable(body) ? 1 : 0),
      dups: d.questions.filter((q) => (q.timesAsked ?? 1) > 1).length,
      questions: d.questions.length,
      explanations: d.questions.filter((q) => q.explanation).length,
    }
  })

  const best = (label, why, pred, key) => {
    const pool = scored.filter(pred)
    if (!pool.length) return null
    const top = pool.sort((a, b) => key(b) - key(a))[0]
    return { ...top, label, why }
  }
  const picks = [
    best('long', '教材が長い（読む負荷・折り返しの確認）', (t) => t.bodyLen > 0, (t) => t.bodyLen),
    best('figure', '図の画像がある問題を含む', (t) => t.figures > 0, (t) => t.figures * 1000 + t.bodyLen),
    best('table', '表の書き起こしがある（横スクロールの確認）', (t) => t.tables > 0, (t) => t.tables * 1000 + t.bodyLen),
    best('dup', '重複バッジが出る問題を含む', (t) => t.dups > 0, (t) => t.dups * 1000 + t.bodyLen),
    best('terms', '用語ポップが多い（ポップの配置確認）', (t) => t.terms > 0, (t) => t.terms),
    best('sparse', '過去問が少ない（情報量の少ない側）', (t) => t.questions > 0, (t) => -t.questions * 1000 - t.bodyLen),
  ].filter(Boolean)

  const out = []
  const used = new Set()
  for (const p of picks) {
    if (used.has(p.id)) continue
    used.add(p.id)
    out.push(p)
  }
  const missing = ['long', 'figure', 'table', 'dup', 'terms', 'sparse'].filter(
    (l) => !picks.some((p) => p.label === l),
  )
  return {
    picks: out,
    middleNo: out[0]?.middleNo ?? all[0]?.middleNo ?? 1,
    probed: details.length,
    total: all.length,
    missing,
  }
}


const ACTIONS = [
  {
    name: 'account-menu',
    routeKey: 'home',
    desc: 'アカウントメニューを開く',
    target: (p) => p.locator('.account-btn'),
    perform: async (p) => {
      await p.locator('.account-btn').click()
      await p.locator('.account-menu').waitFor({ timeout: 3000 })
    },
  },
  {
    name: 'term-pop',
    routeKey: 'topic-terms',
    desc: '用語ポップを開く',
    target: (p) => p.locator('.term-btn').first(),
    perform: async (p) => {
      await p.locator('.term-btn').first().click()
      await p.locator('.term-card').waitFor({ timeout: 3000 })
    },
  },
  {
    name: 'detail-open',
    routeKey: 'topic-long',
    desc: '「詳しく解説」の折りたたみを開く',
    target: (p) => p.getByRole('button', { name: '詳しく解説' }),
    perform: async (p) => {
      await p.getByRole('button', { name: '詳しく解説' }).click()
      await p.locator('.md-detail').waitFor({ timeout: 3000 })
    },
  },
  {
    name: 'answer-explanation',
    routeKey: 'topic-long',
    desc: '「答えを見る」→「解説」を開く',
    target: (p) => p.getByRole('button', { name: '答えを見る' }).first(),
    perform: async (p) => {
      await p.getByRole('button', { name: '答えを見る' }).first().click()
      const expl = p.getByRole('button', { name: '解説', exact: true }).first()
      if (await expl.count()) {
        await expl.click()
        await p.locator('.expl').first().waitFor({ timeout: 3000 })
      }
    },
  },
  {
    name: 'figure-zoom',
    routeKey: 'topic-figure',
    desc: '図を原寸に拡大する',
    target: (p) => p.locator('.figure-zoom').first(),
    perform: async (p) => {
      await p.locator('.figure-zoom').first().click()
      await p.locator('.figure-image.zoomed, .md-figure.zoomed').first().waitFor({ timeout: 3000 })
    },
  },
  {
    name: 'topics-filter',
    routeKey: 'topics-middle',
    desc: '理解度の絞り込みチップを押す',
    target: (p) => p.locator('.chip-f.check').first(),
    perform: async (p) => {
      await p.locator('.chip-f.check').first().click()
      await p.waitForTimeout(600)
    },
  },
  {
    name: 'answer-choice',
    routeKey: 'session',
    desc: '1問答えた直後（練習系は正誤の色、模試は次の問題）',
    serial: true,
    target: (p) => p.locator('.choices button.choice').first(),
    perform: async (p) => {
      const before = (await p.locator('.exam-top .idx').textContent().catch(() => '')) ?? ''
      await p.locator('.choices button.choice').first().click()
      await p
        .waitForFunction(
          (was) => {
            if (document.querySelector('.verdict')) return true
            const idx = document.querySelector('.exam-top .idx')
            return !!idx && idx.textContent !== was
          },
          before,
          { timeout: 6000 },
        )
        .catch(() => {})
    },
  },
  {
    name: 'register-tab',
    routeKey: 'home',
    account: 'guest',
    desc: '新規登録タブに切り替える',
    target: (p) => p.getByRole('button', { name: '新規登録' }).first(),
    perform: async (p) => {
      await p.getByRole('button', { name: '新規登録' }).first().click()
      await p.waitForTimeout(400)
    },
  },
]


const axeSource = readFileSync(AXE_PATH, 'utf8')

function fileNameOf(s) {
  const parts = [s.account, s.routeKey, s.width, s.scheme, s.state]
  if (s.action) parts.splice(2, 0, s.action)
  return `${parts.join('__')}.png`.replace(/[^\w.\-]+/g, '_')
}

const MEASURE = () => {
  const de = document.documentElement
  const scrollWidth = Math.max(de.scrollWidth, document.body?.scrollWidth ?? 0)
  const clientWidth = de.clientWidth
  const leaves = []
  let overflowLeaves = 0
  let clippedLeaves = 0
  const wide = []
  for (const el of document.querySelectorAll('body *')) {
    const r = el.getBoundingClientRect()
    if (r.width > 0 && r.right > clientWidth + 1 && wide.length < 8) {
      wide.push({
        tag: el.tagName.toLowerCase(),
        cls: (el.className && String(el.className)).slice(0, 60),
        right: Math.round(r.right),
        text: (el.textContent ?? '').trim().slice(0, 40),
      })
    }
    if (el.children.length > 0) continue
    if (el.clientWidth === 0) continue
    if (el.scrollWidth > el.clientWidth + 1) {
      const ox = getComputedStyle(el).overflowX
      const intentional = ox === 'auto' || ox === 'scroll'
      overflowLeaves++
      if (!intentional) clippedLeaves++
      if (leaves.length < 8) {
        leaves.push({
          tag: el.tagName.toLowerCase(),
          cls: (el.className && String(el.className)).slice(0, 60),
          scrollWidth: el.scrollWidth,
          clientWidth: el.clientWidth,
          overflowX: ox,
          intentional,
          text: (el.textContent ?? '').trim().slice(0, 40),
        })
      }
    }
  }
  return {
    hscroll: scrollWidth > clientWidth + 1,
    scrollWidth,
    clientWidth,
    docHeight: de.scrollHeight,
    overflowLeaves,
    clippedLeaves,
    overflowSamples: leaves,
    widerThanViewport: wide,
    textLen: (document.body?.innerText ?? '').length,
    title: document.title,
    loadingText: /読み込み中|集計中/.test(document.body?.innerText ?? ''),
  }
}

async function shoot(browser, spec) {
  const started = Date.now()
  const rec = {
    file: fileNameOf(spec),
    route: spec.path,
    routeKey: spec.routeKey,
    routeNote: spec.routeNote ?? null,
    account: spec.account,
    width: spec.width,
    height: spec.height,
    scheme: spec.scheme,
    state: spec.state,
    action: spec.action ?? null,
    expectFailure: !!spec.expectFailure,
    consoleErrors: [],
    consoleWarnings: [],
    pageErrors: [],
    failedRequests: [],
    axe: null,
    error: null,
  }
  let context
  try {
    context = await browser.newContext({
      viewport: { width: spec.width, height: spec.height },
      colorScheme: spec.scheme,
      locale: 'ja-JP',
      timezoneId: 'Asia/Tokyo',
    })
    if (spec.token) {
      await context.addInitScript(
        ([k, v]) => {
          try {
            localStorage.setItem(k, v)
          } catch {}
        },
        [TOKEN_KEY, spec.token],
      )
    }
    if (spec.axe) await context.addInitScript({ content: axeSource })

    const page = await context.newPage()
    page.on('console', (m) => {
      const t = m.type()
      if (t === 'error') rec.consoleErrors.push(m.text().slice(0, 300))
      else if (t === 'warning') rec.consoleWarnings.push(m.text().slice(0, 300))
    })
    page.on('pageerror', (e) => rec.pageErrors.push(String(e.message).slice(0, 300)))
    page.on('requestfailed', (r) =>
      rec.failedRequests.push({ url: r.url().replace(BASE, ''), status: null, why: r.failure()?.errorText ?? null }),
    )
    page.on('response', (r) => {
      if (r.status() >= 400) rec.failedRequests.push({ url: r.url().replace(BASE, ''), status: r.status() })
    })

    if (spec.state === 'loading') {
      await page.route('**/api/**', async (route) => {
        await new Promise((r) => setTimeout(r, 3000))
        await route.continue()
      })
    } else if (spec.state === 'api500') {
      await page.route('**/api/**', (route) =>
        route.fulfill({
          status: 500,
          contentType: 'application/json',
          body: JSON.stringify({ error: 'サーバでエラーが発生しました' }),
        }),
      )
    } else if (spec.state === 'offline') {
      await page.route('**/api/**', (route) => route.abort('failed'))
    }

    const url = `${BASE}${spec.path}`
    if (spec.state === 'loading') {
      await page.goto(url, { waitUntil: 'commit', timeout: 20000 })
      await page.waitForTimeout(1500)
    } else {
      await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 25000 })
      await page.waitForLoadState('networkidle', { timeout: 12000 }).catch(() => {})
      await page.waitForTimeout(500)
    }

    const shots = []
    if (spec.action) {
      const def = ACTIONS.find((a) => a.name === spec.action)
      const target = def.target(page)
      const n = await target.count().catch(() => 0)
      if (n === 0) {
        rec.error = `操作の対象が見つからない（${def.desc}）`
        rec.skipped = true
        rec.file = null
      } else {
        await target.scrollIntoViewIfNeeded().catch(() => {})
        await target.focus().catch(() => {})
        await page.waitForTimeout(200)
        shots.push({ suffix: 'focus', rec: { ...rec, state: `${spec.state}-focus` } })
        await def.perform(page)
        await page.waitForTimeout(400)
      }
    }

    const take = async (r) => {
      const m = await page.evaluate(MEASURE)
      Object.assign(r, m)
      const file = fileNameOf(r)
      r.file = file
      const opts = { path: join(OUT, file), fullPage: true }
      if (m.docHeight > 12000) {
        opts.clip = { x: 0, y: 0, width: spec.width, height: 12000 }
        r.clipped = true
      }
      await page.screenshot(opts)
    }

    const results = []
    for (const s of shots) {
      const r = { ...rec, ...s.rec, consoleErrors: [...rec.consoleErrors] }
      await take(r)
      r.ms = Date.now() - started
      results.push(r)
    }
    if (!rec.skipped) {
      await take(rec)
      if (spec.axe) {
        rec.axe = await page
          .evaluate(async () => {
            const r = await window.axe.run(document, {
              resultTypes: ['violations'],
              runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'best-practice'] },
            })
            return r.violations.map((v) => ({
              id: v.id,
              impact: v.impact,
              help: v.help,
              nodes: v.nodes.length,
              sample: v.nodes[0]?.html?.slice(0, 160) ?? null,
            }))
          })
          .catch((e) => ({ error: String(e).slice(0, 200) }))
      }
    }
    rec.ms = Date.now() - started
    results.push(rec)
    return results
  } catch (e) {
    rec.error = String(e?.message ?? e).slice(0, 300)
    rec.ms = Date.now() - started
    return [rec]
  } finally {
    await context?.close().catch(() => {})
  }
}


function buildSpecs(fx, reps, middleNo) {
  const specs = []
  const topicRoutes = reps.map((r) => ({
    key: `topic-${r.label}`,
    path: `/topics/${r.id}`,
    note: `${r.term}（${r.why}）`,
  }))
  const bogus = '00000000-0000-4000-8000-000000000000'

  const accounts = [
    { key: 'guest', token: null },
    { key: 'audit_new', token: fx.audit_new.token, inprog: bogus, done: bogus },
    {
      key: 'audit_mid',
      token: fx.audit_mid.token,
      inprog: fx.audit_mid.inProgressSessionId ?? bogus,
      done: fx.audit_mid.completedSessionIds?.[0] ?? bogus,
    },
    {
      key: 'audit_heavy',
      token: fx.audit_heavy.token,
      inprog: bogus,
      done: fx.audit_heavy.completedSessionIds?.[0] ?? bogus,
    },
  ]
  const byKey = Object.fromEntries(accounts.map((a) => [a.key, a]))

  const routesFor = (a) => [
    { key: 'home', path: '/' },
    { key: 'topics', path: '/topics' },
    { key: 'topics-middle', path: `/topics?middleNo=${middleNo}` },
    ...topicRoutes,
    { key: 'practice', path: '/practice' },
    { key: 'exams', path: '/exams' },
    {
      key: 'session',
      path: `/sessions/${a.inprog}`,
      note: a.inprog === bogus ? '存在しないセッション（エラー状態）' : '中断中のセッション',
      expectFailure: a.inprog === bogus,
    },
    {
      key: 'result',
      path: `/sessions/${a.done}/result`,
      note: a.done === bogus ? '存在しないセッション（エラー状態）' : '完走した結果',
      expectFailure: a.done === bogus,
    },
    { key: 'history', path: '/history' },
    { key: 'feedback', path: '/feedback', note: 'フィードバック（要件 §5.5-4）。直前の画面を添えるチェックは /topics/:id の後に開くと出る' },
    { key: 'notfound', path: '/no-such-page-xyz', note: '存在しない URL（SPA のフォールバック）' },
  ]

  const push = (a, r, wd, scheme, state, extra = {}) =>
    specs.push({
      account: a.key,
      token: a.token,
      routeKey: r.key,
      routeNote: r.note ?? null,
      path: r.path,
      width: wd.w,
      height: wd.h,
      scheme,
      state,
      expectFailure: !!r.expectFailure || ['loading', 'api500', 'offline'].includes(state),
      ...extra,
    })

  const mid = byKey.audit_mid
  for (const r of routesFor(mid))
    for (const wd of WIDTHS)
      for (const sc of SCHEMES)
        push(mid, r, wd, sc, 'normal', {
          axe: wd.w === 1280 && sc === 'light',
        })

  for (const key of ['audit_new', 'audit_heavy']) {
    const a = byKey[key]
    for (const r of routesFor(a)) push(a, r, WIDTHS[2], 'light', 'normal')
  }

  const guest = { ...byKey.guest, inprog: bogus, done: bogus }
  for (const wd of WIDTHS)
    for (const sc of SCHEMES)
      push(guest, { key: 'home', path: '/' }, wd, sc, 'normal', { axe: wd.w === 1280 && sc === 'light' })
  for (const r of [
    { key: 'topics', path: '/topics', note: '未ログインで深いリンクを開いた場合' },
    { key: 'notfound', path: '/no-such-page-xyz' },
  ])
    push(guest, r, WIDTHS[2], 'light', 'normal')

  const stateRoutes = routesFor(mid).filter((r) =>
    ['home', 'topics', 'practice', 'exams', 'session', 'result', 'history', topicRoutes[0]?.key].includes(r.key),
  )
  for (const state of ['loading', 'api500', 'offline'])
    for (const r of stateRoutes) push(mid, r, WIDTHS[2], 'light', state)
  for (const state of ['loading', 'api500'])
    for (const r of stateRoutes.slice(0, 3)) push(mid, r, WIDTHS[0], 'light', state)

  for (const def of ACTIONS) {
    const a = byKey[def.account ?? 'audit_mid']
    const all = routesFor(a)
    const r = all.find((x) => x.key === def.routeKey) ?? topicRoutes[0]
    const widths = def.serial ? [WIDTHS[2]] : [WIDTHS[2], WIDTHS[0]]
    for (const wd of widths)
      push({ ...a }, r, wd, 'light', 'action', { action: def.name, serial: !!def.serial })
  }

  return specs
}


function removePreviousShots(out) {
  const listPath = join(out, 'manifest.json')
  let listed = null
  try {
    const shots = JSON.parse(readFileSync(listPath, 'utf8')).shots
    if (Array.isArray(shots)) listed = shots.map((x) => x?.file).filter((f) => typeof f === 'string' && f === basename(f))
  } catch {
    listed = null
  }
  const files = listed ?? readdirSync(out).filter((n) => n.endsWith('.png'))
  for (const f of files) rmSync(join(out, f), { force: true })
  rmSync(listPath, { force: true })
}

async function main() {
  console.log(`▶ L5 画面の検査 — exam=${EXAM} base=${BASE}`)
  console.log(`  出力先: ${OUT}`)

  if (existsSync(OUT) && !has('--keep')) removePreviousShots(OUT)
  mkdirSync(OUT, { recursive: true })

  const fx = await buildFixtures(BASE, { log: (s) => console.log(s) })
  const { picks, middleNo, probed, total, missing } = await pickTopics(fx.audit_mid.token)
  console.log(`  代表の論点（全 ${total} 論点のうち ${probed} 件を読んで選定）:`)
  for (const p of picks) console.log(`    #${p.id} ${p.term} — ${p.why}`)
  if (missing.length) console.log(`    ! 該当する論点が無い観点: ${missing.join(', ')}`)

  let specs = buildSpecs(fx, picks, middleNo)
  if (LIMIT) specs = specs.slice(0, LIMIT)
  console.log(`▶ ${specs.length} 組合せを撮る（並列 ${CONCURRENCY}）`)

  const browser = await chromium.launch()
  const shots = []
  let done = 0
  const parallel = specs.filter((s) => !s.serial)
  const serial = specs.filter((s) => s.serial)

  const runOne = async (s) => {
    const rs = await shoot(browser, s)
    shots.push(...rs)
    done++
    if (done % 20 === 0) console.log(`  ${done}/${specs.length}`)
  }

  const queue = [...parallel]
  await Promise.all(
    Array.from({ length: CONCURRENCY }, async () => {
      for (;;) {
        const s = queue.shift()
        if (!s) return
        await runOne(s)
      }
    }),
  )
  for (const s of serial) await runOne(s)

  await browser.close()

  const sum = (f) => shots.reduce((n, s) => n + f(s), 0)
  const real = (f) => shots.reduce((n, s) => n + (s.expectFailure ? 0 : f(s)), 0)
  const summary = {
    shots: shots.length,
    ok: shots.filter((s) => !s.error).length,
    errors: shots.filter((s) => s.error).length,
    hscroll: shots.filter((s) => s.hscroll).length,
    consoleErrors: real((s) => s.consoleErrors?.length ?? 0),
    consoleErrorsInBrokenStates: sum((s) => (s.expectFailure ? s.consoleErrors?.length ?? 0 : 0)),
    consoleWarnings: real((s) => s.consoleWarnings?.length ?? 0),
    pageErrors: real((s) => s.pageErrors?.length ?? 0),
    pageErrorsInBrokenStates: sum((s) => (s.expectFailure ? s.pageErrors?.length ?? 0 : 0)),
    failedRequests: real((s) => s.failedRequests?.length ?? 0),
    clippedLeaves: sum((s) => s.clippedLeaves ?? 0),
    axeRuns: shots.filter((s) => Array.isArray(s.axe)).length,
    axeViolations: sum((s) => (Array.isArray(s.axe) ? s.axe.length : 0)),
    axeViolationIds: [
      ...new Set(shots.flatMap((s) => (Array.isArray(s.axe) ? s.axe.map((v) => v.id) : []))),
    ].sort(),
    stuckLoading: shots.filter((s) => !s.expectFailure && s.loadingText).length,
    spinnerOnError: shots.filter(
      (s) => ['api500', 'offline'].includes(s.state) && s.loadingText,
    ).length,
    skippedActions: shots.filter((s) => s.skipped).length,
  }

  const manifest = {
    exam: EXAM,
    base: BASE,
    takenAt: new Date().toISOString(),
    out: OUT,
    widths: WIDTHS,
    schemes: SCHEMES,
    accounts: Object.fromEntries(
      Object.entries(fx).map(([k, v]) => [
        k,
        { email: v.email, inProgressSessionId: v.inProgressSessionId ?? null, completedSessions: (v.completedSessionIds ?? []).length },
      ]),
    ),
    representativeTopics: picks,
    representativeMissing: missing,
    topicsProbed: { probed, total },
    actions: ACTIONS.map((a) => ({ name: a.name, desc: a.desc, route: a.routeKey })),
    summary,
    shots: shots.sort((a, b) => ((a.file ?? a.routeKey) < (b.file ?? b.routeKey) ? -1 : 1)),
  }
  writeFileSync(join(OUT, 'manifest.json'), JSON.stringify(manifest, null, 2))

  console.log('')
  console.log('── 結果 ─────────────────────────────')
  for (const [k, v] of Object.entries(summary)) console.log(`  ${k}: ${Array.isArray(v) ? v.join(', ') || '(なし)' : v}`)
  console.log(`  manifest: ${join(OUT, 'manifest.json')}`)
  if (summary.hscroll > 0) {
    console.log('')
    console.log('  ページ全体に横スクロールが出たショット（不合格候補）:')
    for (const s of shots.filter((x) => x.hscroll).slice(0, 20))
      console.log(`    ${s.file}  ${s.scrollWidth} > ${s.clientWidth}`)
  }
  const noisy = shots.filter((s) => !s.expectFailure && (s.consoleErrors.length || s.pageErrors.length))
  if (noisy.length) {
    console.log('')
    console.log('  コンソールにエラーが出たショット（わざと壊した状態を除く）:')
    for (const s of noisy.slice(0, 20))
      console.log(`    ${s.file}: ${[...s.consoleErrors, ...s.pageErrors].slice(0, 2).join(' / ')}`)
  }
  if (summary.stuckLoading > 0) {
    console.log('')
    console.log('  通常状態なのに「読み込み中…」のまま撮れたショット（無限スピナーの疑い）:')
    for (const s of shots.filter((x) => !x.expectFailure && x.loadingText)) console.log(`    ${s.file}`)
  }
  if (summary.spinnerOnError > 0) {
    console.log('')
    console.log('  API 500 / 通信断なのに「読み込み中…」のまま（無限スピナー。L5 では不合格）:')
    for (const s of shots.filter((x) => ['api500', 'offline'].includes(x.state) && x.loadingText))
      console.log(`    ${s.file}`)
  }
  if (summary.errors > 0) {
    console.log('')
    console.log('  撮れなかった組合せ:')
    for (const s of shots.filter((x) => x.error))
      console.log(`    ${s.file ?? `${s.account}/${s.routeKey}/${s.action ?? s.state}/${s.width}`}: ${s.error}`)
  }
  if (missing.length) {
    console.log('')
    console.log(`  代表を選べなかった観点（このデータには該当する論点が無い）: ${missing.join(', ')}`)
  }
}

main().catch((e) => {
  if (e instanceof UnreadableAnswer) {
    process.stdout.write(`${toolErrorLine(e)}\n`)
    process.exitCode = 1
    return
  }
  console.error(e)
  process.exit(1)
})
