#!/usr/bin/env node
import { readFileSync, mkdirSync } from 'node:fs'
import { dirname } from 'node:path'
import { chromium } from 'playwright'

const timeoutMs = Math.max(1, Number(process.argv[2] ?? 30)) * 1000
const jobs = JSON.parse(readFileSync(0, 'utf-8'))
const failed = []
let browser
try {
  browser = await chromium.launch()
} catch (e) {
  for (const j of jobs) failed.push({ src: j.src, reason: `Chromium を起こせない: ${String(e.message ?? e).split('\n')[0]}` })
  process.stdout.write(JSON.stringify({ failed }))
  process.exit(2)
}

async function loadFigure(page, src) {
  await page.route('**/*', (route) => route.abort())
  const svg = readFileSync(src)
  const url = `data:image/svg+xml;base64,${svg.toString('base64')}`
  await page.setContent(
    '<!doctype html><html><head><meta charset="utf-8"><style>html,body{margin:0;padding:0;background:#fff}img{display:block}</style></head>' +
      `<body><img id="fig" alt="" src="${url}"></body></html>`,
  )
}

async function drawOne(context, src, dst) {
  const page = await context.newPage()
  let timer
  try {
    const work = (async () => {
      await loadFigure(page, src)
      const size = await page.evaluate(async () => {
        const img = document.getElementById('fig')
        await img.decode()
        return { w: img.naturalWidth, h: img.naturalHeight }
      })
      if (!size || size.w < 1 || size.h < 1) throw new Error('幅か高さが無い')
      await page.evaluate(({ w, h }) => {
        const img = document.getElementById('fig')
        img.style.width = `${w}px`
        img.style.height = `${h}px`
      }, size)
      mkdirSync(dirname(dst), { recursive: true })
      await page.locator('#fig').screenshot({ path: dst, type: 'png' })
    })()
    const limit = new Promise((_, reject) => {
      timer = setTimeout(() => reject(new Error(`描く待ち時間の上限（${timeoutMs / 1000} 秒）を超えた`)), timeoutMs)
    })
    await Promise.race([work, limit])
  } finally {
    clearTimeout(timer)
    await page.close().catch(() => {})
  }
}

try {
  const context = await browser.newContext({ viewport: { width: 4000, height: 4000 }, deviceScaleFactor: 1 })
  for (const { src, dst } of jobs) {
    try {
      await drawOne(context, src, dst)
    } catch (e) {
      failed.push({ src, reason: String(e.message ?? e).split('\n')[0] })
    }
  }
} finally {
  await browser.close()
}
process.stdout.write(JSON.stringify({ failed }))
