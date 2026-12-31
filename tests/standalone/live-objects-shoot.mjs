// Slice 2 screenshot + Arabic teacher live-edit journey driver (ZadLoop).
// Usage: node tests/standalone/live-objects-shoot.mjs <distDir> <outDir>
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

async function openWidget(page, entryId) {
  await page.click('.dock [data-tool="teaching"]')
  await page.waitForSelector('.flyout__section')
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

// 1. Arabic teacher live-edit journey at 1912x897
{
  const { ctx, page } = await open(1912, 897)
  const steps = []
  const dir = await page.evaluate(() => document.documentElement.dir || getComputedStyle(document.body).direction)
  assert(dir === 'rtl', `expected rtl, got ${dir}`)

  // Step 1: Fractions place on page
  await openWidget(page, 'fraction')
  await page.waitForSelector('.fraction')
  await page.locator('.fraction button[aria-label="تظليل جزء إضافي"]').first().click()
  await page.locator('.fraction button', { hasText: 'ضع الكسر على الصفحة' }).click()
  await page.waitForTimeout(300)
  const fracBtn = page.locator('.live-edit-btn[data-live-widget="fraction"]')
  await fracBtn.waitFor({ state: 'visible', timeout: 5000 })
  const fracBtnText = (await fracBtn.textContent())?.trim() ?? ''
  assert(fracBtnText.includes('تعديل في'), `fraction live button missing تعديل في: ${fracBtnText}`)
  await closePanel(page, 'الكسور التفاعلية')
  await page.screenshot({ path: `${outDir}/journey-01-fraction-placed.png` })
  steps.push({ step: 'fraction-placed', buttonText: fracBtnText })

  // Step 2: Reopen Fractions via PropertyBar live button and update in place
  await fracBtn.click()
  await page.waitForSelector('.fraction')
  const fracUpdateBtn = page.locator('.fraction button', { hasText: 'تحديث على الصفحة' })
  await fracUpdateBtn.waitFor({ state: 'visible', timeout: 5000 })
  await page.locator('.fraction button[aria-label="تظليل جزء أقل"]').first().click()
  await fracUpdateBtn.click()
  await page.waitForTimeout(300)
  await fracBtn.waitFor({ state: 'visible', timeout: 5000 })
  await closePanel(page, 'الكسور التفاعلية')
  await page.screenshot({ path: `${outDir}/journey-02-fraction-updated.png` })
  steps.push({ step: 'fraction-updated', updateButtonSeen: true })

  // Step 3: Clock place on page, close panel, right-click for CanvasContextMenu
  // Remove previous selected fraction? Keep fraction and verify right-click hits clock (stacked at center).
  await page.keyboard.press('Delete')
  await page.waitForTimeout(150)
  await openWidget(page, 'clock')
  await page.waitForSelector('.clock')
  await page.locator('.clock button', { hasText: 'ضع الوقت على الصفحة' }).click()
  await page.waitForTimeout(300)
  await closePanel(page, 'الساعة التعليمية')

  const canvas = await page.$('.canvas-layer--overlay')
  const cb = await canvas.boundingBox()
  const cx = cb.x + cb.width / 2
  const cy = cb.y + cb.height * 0.45
  await page.mouse.click(cx, cy, { button: 'right' })
  await page.waitForSelector('[role="menu"], .menu', { timeout: 5000 })
  const allMenuTexts = await page.locator('[role="menuitem"], .menu__item').allTextContents()
  const menuItem = page.locator('[role="menuitem"], .menu__item', { hasText: 'تعديل في الساعة التعليمية' })
  const menuCount = await menuItem.count()
  assert(menuCount > 0, `context menu missing تعديل في الساعة التعليمية; got: ${JSON.stringify(allMenuTexts)}`)
  await page.screenshot({ path: `${outDir}/journey-03-clock-context-menu.png` })
  await menuItem.first().click()
  await page.waitForSelector('.clock')
  const clockUpdateBtn = page.locator('.clock button', { hasText: 'تحديث على الصفحة' })
  await clockUpdateBtn.waitFor({ state: 'visible', timeout: 5000 })
  await page.locator('.clock button', { hasText: '+1h' }).click()
  await clockUpdateBtn.click()
  await page.waitForTimeout(300)
  await page.screenshot({ path: `${outDir}/journey-04-clock-updated.png` })
  steps.push({ step: 'clock-context-menu-and-updated', menuCount })
  await closePanel(page, 'الساعة التعليمية')

  // Step 4: Balance scale + Place value
  await openWidget(page, 'balance')
  await page.waitForSelector('.balance')
  await page.locator('.balance button', { hasText: 'ضع النتيجة على الصفحة' }).click()
  await page.waitForTimeout(300)
  const balBtn = page.locator('.live-edit-btn[data-live-widget="balance"]')
  await balBtn.waitFor({ state: 'visible', timeout: 5000 })
  const balBtnText = (await balBtn.textContent())?.trim() ?? ''
  assert(balBtnText.includes('تعديل في الميزان'), `unexpected balance label: ${balBtnText}`)
  await page.screenshot({ path: `${outDir}/journey-05-balance-placed.png` })
  steps.push({ step: 'balance-placed', buttonText: balBtnText })
  await closePanel(page, 'الميزان')

  await openWidget(page, 'placevalue')
  await page.waitForSelector('.place-value')
  await page.locator('.place-value button', { hasText: 'ضع العدد على الصفحة' }).click()
  await page.waitForTimeout(300)
  const pvBtn = page.locator('.live-edit-btn[data-live-widget="placevalue"]')
  await pvBtn.waitFor({ state: 'visible', timeout: 5000 })
  const pvBtnText = (await pvBtn.textContent())?.trim() ?? ''
  assert(pvBtnText.includes('تعديل في مكعبات القيمة المكانية'), `unexpected placeValue label: ${pvBtnText}`)
  await closePanel(page, 'مكعبات القيمة المكانية')
  await pvBtn.click()
  await page.waitForSelector('.place-value')
  const pvUpdateBtn = page.locator('.place-value button', { hasText: 'تحديث على الصفحة' })
  await pvUpdateBtn.waitFor({ state: 'visible', timeout: 5000 })
  await pvUpdateBtn.click()
  await page.waitForTimeout(300)
  await page.screenshot({ path: `${outDir}/journey-06-placevalue-updated.png` })
  steps.push({ step: 'placevalue-placed-and-updated', buttonText: pvBtnText })
  await closePanel(page, 'مكعبات القيمة المكانية')

  // Step 5: Undo from topbar
  await page.click('.topbar__center .icon-btn >> nth=0')
  await page.waitForTimeout(400)
  await page.screenshot({ path: `${outDir}/journey-07-undo.png` })
  steps.push({ step: 'undo-from-topbar' })

  // Step 6: Check reload persistence (browser autosave/backup)
  await page.reload()
  await page.waitForSelector('.dock', { timeout: 20000 })
  await page.waitForTimeout(800)
  const liveAfterReload = await page.evaluate(async () => {
    const dbs = typeof indexedDB.databases === 'function' ? await indexedDB.databases() : []
    return { dbs: dbs.map((d) => d.name) }
  })
  report.journey = { dir, steps, reloadCheck: liveAfterReload }
  await ctx.close()
}

// 2. Multi-viewport checks
const sizes = [
  [1912, 897],
  [1366, 768],
  [1024, 768],
  [768, 1024],
  [390, 844]
]
for (const [w, h] of sizes) {
  const { ctx, page } = await open(w, h)
  const dir = await page.evaluate(() => document.documentElement.dir || getComputedStyle(document.body).direction)
  await openWidget(page, 'fraction')
  await page.waitForSelector('.fraction')
  await page.locator('.fraction button', { hasText: 'ضع الكسر على الصفحة' }).click()
  await page.waitForTimeout(300)
  await closePanel(page, 'الكسور التفاعلية')
  const liveBtn = page.locator('.live-edit-btn[data-live-widget="fraction"]')
  const btnVisible = await liveBtn.isVisible()
  const btnText = btnVisible ? (await liveBtn.textContent())?.trim() ?? '' : ''
  const rootOverflow = await page.evaluate(
    () => document.documentElement.scrollWidth > innerWidth || document.documentElement.scrollHeight > innerHeight
  )
  await page.screenshot({ path: `${outDir}/live-${w}x${h}.png` })
  report.viewports.push({ size: `${w}x${h}`, dir, btnVisible, btnText, rootOverflow })
  await ctx.close()
}

await browser.close()
server.close()
fs.writeFileSync(`${outDir}/report.json`, JSON.stringify({ report, errors }, null, 2))
console.log(JSON.stringify({ errors: errors.slice(0, 10), report }, null, 2))
if (errors.length > 0) process.exitCode = 1
