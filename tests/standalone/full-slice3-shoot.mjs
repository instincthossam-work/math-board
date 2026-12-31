// Slice 3 full end-to-end screenshot + Arabic teacher journey driver (ZadLoop).
// Usage: node tests/standalone/full-slice3-shoot.mjs <distDir> <outDir>
import { chromium } from '@playwright/test'
import http from 'node:http'
import fs from 'node:fs'
import path from 'node:path'

const [dist, outDir] = process.argv.slice(2)
fs.mkdirSync(outDir, { recursive: true })
const types = {
  '.html': 'text/html',
  '.js': 'text/javascript',
  '.mjs': 'text/javascript',
  '.css': 'text/css',
  '.json': 'application/json',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.wasm': 'application/wasm',
  '.ttf': 'font/ttf',
  '.pfb': 'application/octet-stream',
  '.bcmap': 'application/octet-stream'
}
const rootResolved = path.resolve(dist)
const server = http.createServer((req, res) => {
  let p = decodeURIComponent(new URL(req.url, 'http://x').pathname)
  if (p.endsWith('/')) p += 'index.html'
  const f = path.join(rootResolved, p)
  if (!f.startsWith(rootResolved) || !fs.existsSync(f)) {
    res.writeHead(404)
    return res.end()
  }
  res.writeHead(200, { 'content-type': types[path.extname(f)] ?? 'application/octet-stream' })
  fs.createReadStream(f).pipe(res)
}).listen(0)
const port = server.address().port
const url = `http://127.0.0.1:${port}/`

const browser = await chromium.launch({ channel: process.env.TB_BROWSER_CHANNEL || undefined })
const errors = []
const report = { viewports: [], journey: {} }

function assert(cond, msg) {
  if (!cond) throw new Error(`ASSERTION FAILED: ${msg}`)
}

async function open(w, h) {
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, locale: 'ar-EG' })
  const page = await ctx.newPage()
  page.on('pageerror', (e) => errors.push(`${w}x${h} pageerror: ${e.message}`))
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(`${w}x${h} console: ${m.text()}`)
  })
  await page.goto(url)
  await page.waitForSelector('.dock', { timeout: 20000 })
  return { ctx, page }
}

async function openInsert(page, cmd) {
  await page.click('.dock [data-tool="insert"]')
  await page.waitForSelector(`[data-insert-cmd="${cmd}"]`, { timeout: 5000 })
  await page.click(`[data-insert-cmd="${cmd}"]`)
  await page.waitForTimeout(250)
}

async function openWidget(page, entryId) {
  await page.click('.dock [data-tool="teaching"]')
  await page.waitForSelector('.flyout__section', { timeout: 5000 })
  await page.click(`[data-entry="${entryId}"]`)
  await page.waitForTimeout(250)
}

async function closePanel(page, title) {
  const btn = page.locator(`button[aria-label="إغلاق ${title}"]`)
  if ((await btn.count()) > 0 && (await btn.first().isVisible())) {
    await btn.first().click()
    await page.waitForTimeout(200)
  }
}

// 1. Full Arabic teacher journey at 1912x897
{
  const { ctx, page } = await open(1912, 897)
  const dir = await page.evaluate(() => document.documentElement.dir || getComputedStyle(document.body).direction)
  assert(dir === 'rtl', `expected rtl, got ${dir}`)
  const steps = []

  // Step 1: Open Memo Studio & screenshot dialog
  await openInsert(page, 'insert.memo')
  await page.waitForSelector('.memo-studio', { timeout: 5000 })
  await page.screenshot({ path: `${outDir}/01-memo-studio.png` })
  steps.push('memo-studio-opened')

  // Step 2: Set A4 Portrait, Emerald theme, insert editable cover
  await page.click('[data-memo-a4="portrait"]')
  await page.waitForTimeout(150)
  await page.click('[data-memo-theme="emerald"]')
  await page.click('[data-memo-action="insert-cover"]')
  await page.waitForTimeout(450)
  await page.screenshot({ path: `${outDir}/02-memo-cover.png` })
  steps.push('memo-cover-inserted')

  // Step 3: Add page 2, insert card + numbering + function table, apply frame & page numbers to all pages
  await page.locator('button', { hasText: 'صفحة جديدة' }).first().click()
  await page.waitForTimeout(250)
  await openInsert(page, 'insert.memo')
  await page.waitForSelector('.memo-studio')
  await page.click('[data-memo-tab="cards"]')
  await page.click('[data-memo-action="insert-card"]')
  await page.waitForTimeout(250)

  await openInsert(page, 'insert.memo')
  await page.click('[data-memo-tab="badges"]')
  await page.click('[data-memo-action="insert-seq"]')
  await page.waitForTimeout(250)

  await openInsert(page, 'insert.memo')
  await page.click('[data-memo-tab="tables"]')
  await page.click('[data-memo-table="function-values"]')
  await page.waitForTimeout(250)

  await openInsert(page, 'insert.memo')
  await page.click('[data-memo-tab="frames"]')
  await page.click('[data-memo-action="apply-frame-all"]')
  await page.waitForTimeout(150)
  await page.click('[data-memo-tab="pageNumbers"]')
  await page.click('[data-memo-action="apply-pagenums"]')
  await page.waitForTimeout(200)
  await page.keyboard.press('Escape')
  await page.waitForTimeout(350)
  await page.screenshot({ path: `${outDir}/03-memo-page2.png` })
  steps.push('memo-page2-built')

  // Step 4: PDF Studio — verify both tabs and add current 2-page lesson to Merge queue
  await openInsert(page, 'file.pdfStudio')
  await page.waitForSelector('.pdf-studio', { timeout: 5000 })
  await page.click('[data-pdf-tab="merge"]')
  await page.click('[data-pdf-add-lesson]')
  await page.waitForSelector('.pdf-merge-item', { timeout: 15000 })
  const totalText = (await page.locator('[data-pdf-merge-total]').textContent())?.trim() ?? ''
  assert(totalText.includes('2'), `expected 2 pages in merge queue, got: ${totalText}`)
  await page.screenshot({ path: `${outDir}/04-pdf-studio-merge.png` })
  await page.keyboard.press('Escape')
  await page.waitForTimeout(250)
  steps.push({ step: 'pdf-studio-merge-lesson', totalText })

  // Step 5: Live non-destructive crop test using a builtin image from Resources panel
  await page.locator('button', { hasText: 'صفحة جديدة' }).first().click()
  await page.waitForTimeout(200)
  await openWidget(page, 'resources')
  await page.waitForSelector('.lib-tile', { timeout: 5000 })
  await page.locator('.lib-tile').first().click()
  await page.waitForTimeout(350)
  await page.locator('[data-live-crop]').waitFor({ state: 'visible', timeout: 5000 })
  await page.click('[data-live-crop]')
  await page.waitForSelector('.crop-dialog', { timeout: 5000 })
  // Adjust width slider to 65%
  await page.locator('.crop-controls input[type="range"]').nth(2).fill('65')
  await page.waitForTimeout(150)
  await page.screenshot({ path: `${outDir}/05-live-crop.png` })
  await page.click('[data-crop-apply]')
  await page.waitForTimeout(300)
  steps.push('live-crop-applied')

  // Step 6: Slice 1 & 2 polish verification — non-overlapping live results + LTR shortcuts in RTL context menu
  await page.locator('button', { hasText: 'صفحة جديدة' }).first().click()
  await page.waitForTimeout(200)
  await openWidget(page, 'fraction')
  await page.locator('.fraction button', { hasText: 'ضع الكسر على الصفحة' }).click()
  await page.waitForTimeout(250)
  await closePanel(page, 'الكسور التفاعلية')

  await openWidget(page, 'clock')
  await page.locator('.clock button', { hasText: 'ضع الوقت على الصفحة' }).click()
  await page.waitForTimeout(250)
  await closePanel(page, 'الساعة التعليمية')

  const canvas = await page.$('.canvas-layer--overlay')
  const cb = await canvas.boundingBox()
  await page.mouse.click(cb.x + cb.width / 2, cb.y + cb.height * 0.45, { button: 'right' })
  await page.waitForSelector('.menu', { timeout: 5000 })
  const shortcutDirs = await page.$$eval('.menu__shortcut', (els) => els.map((e) => e.getAttribute('dir')))
  assert(shortcutDirs.length > 0 && shortcutDirs.every((d) => d === 'ltr'), `expected all shortcuts dir=ltr, got ${JSON.stringify(shortcutDirs)}`)
  await page.screenshot({ path: `${outDir}/06-polish-nonoverlap-rtl.png` })
  await page.keyboard.press('Escape')
  await page.waitForTimeout(200)
  steps.push({ step: 'polish-nonoverlap-rtl', shortcutsLtrCount: shortcutDirs.length })

  // Step 7: Presentation Mode + blackout (B) + exit cleanly
  await page.click('.present-btn')
  await page.waitForSelector('.present', { timeout: 5000 })
  await page.waitForTimeout(250)
  await page.keyboard.press('b')
  await page.waitForSelector('[data-present-blank="black"]', { timeout: 5000 })
  await page.screenshot({ path: `${outDir}/07-presentation.png` })
  await page.keyboard.press('b')
  await page.waitForTimeout(150)
  await page.keyboard.press('Escape')
  await page.waitForTimeout(250)
  steps.push('presentation-blackout-verified')

  report.journey = { dir, steps }
  await ctx.close()
}

// 2. Multi-viewport Memo Studio checks
for (const [w, h] of [
  [1912, 897],
  [1366, 768],
  [1024, 768],
  [390, 844]
]) {
  const { ctx, page } = await open(w, h)
  const dir = await page.evaluate(() => document.documentElement.dir || getComputedStyle(document.body).direction)
  await openInsert(page, 'insert.memo')
  await page.waitForSelector('.memo-studio', { timeout: 5000 })
  await page.waitForTimeout(250)
  const rootOverflow = await page.evaluate(
    () => document.documentElement.scrollWidth > innerWidth || document.documentElement.scrollHeight > innerHeight
  )
  await page.screenshot({ path: `${outDir}/memo-${w}x${h}.png` })
  report.viewports.push({ size: `${w}x${h}`, dir, rootOverflow })
  await ctx.close()
}

await browser.close()
server.close()
fs.writeFileSync(`${outDir}/report.json`, JSON.stringify({ report, errors }, null, 2))
console.log(JSON.stringify({ errors: errors.slice(0, 10), report }, null, 2))
if (errors.length > 0) process.exitCode = 1
