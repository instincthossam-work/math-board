// Slice screenshot + Arabic teacher-journey driver (ZadLoop). Usage: node shoot.mjs <distDir> <outDir>
import { chromium } from '@playwright/test'
import http from 'node:http'
import fs from 'node:fs'
import path from 'node:path'

const [dist, outDir] = process.argv.slice(2)
fs.mkdirSync(outDir, { recursive: true })
const types = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.woff2': 'font/woff2', '.woff': 'font/woff', '.svg': 'image/svg+xml', '.png': 'image/png', '.wasm': 'application/wasm', '.ttf': 'font/ttf', '.pfb': 'application/octet-stream', '.bcmap': 'application/octet-stream' }
const server = http.createServer((req, res) => {
  let p = decodeURIComponent(new URL(req.url, 'http://x').pathname)
  if (p.endsWith('/')) p += 'index.html'
  const f = path.join(path.resolve(dist), p)
  if (!f.startsWith(path.resolve(dist)) || !fs.existsSync(f)) { res.writeHead(404); return res.end() }
  res.writeHead(200, { 'content-type': types[path.extname(f)] ?? 'application/octet-stream' })
  fs.createReadStream(f).pipe(res)
}).listen(0)
const port = server.address().port
const url = `http://127.0.0.1:${port}/`

const browser = await chromium.launch({ channel: process.env.TB_BROWSER_CHANNEL || undefined })
const errors = []
const sizes = [[1912, 897], [1366, 768], [1024, 768], [768, 1024], [390, 844], [844, 390]]
const report = []

async function open(w, h, lang) {
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, locale: lang === 'ar' ? 'ar-EG' : 'en-US' })
  const page = await ctx.newPage()
  page.on('pageerror', (e) => errors.push(`${w}x${h} ${e.message}`))
  page.on('console', (m) => { if (m.type() === 'error') errors.push(`${w}x${h} console: ${m.text()}`) })
  await page.goto(url)
  await page.waitForSelector('.dock', { timeout: 20000 })
  // The browser product defaults to Arabic (web/bridge.ts) on a fresh profile.
  return { ctx, page }
}

for (const [w, h] of sizes) {
  const { ctx, page } = await open(w, h, 'ar')
  const dir = await page.evaluate(() => document.documentElement.dir || getComputedStyle(document.body).direction)
  const groups = await page.$$eval('.dock__group', (els) => els.map((e) => ({ id: e.dataset.group, label: e.getAttribute('aria-label'), n: e.children.length })))
  const dockBox = await page.$eval('.dock', (e) => { const r = e.getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height, sw: e.scrollWidth, cw: e.clientWidth } })
  const rootOverflow = await page.evaluate(() => document.documentElement.scrollWidth > innerWidth || document.documentElement.scrollHeight > innerHeight)
  await page.screenshot({ path: `${outDir}/dock-${w}x${h}.png` })
  await page.click('.dock [data-tool="teaching"]')
  await page.waitForSelector('.flyout__section')
  const sections = await page.$$eval('.flyout__section', (els) => els.map((e) => ({ id: e.dataset.section, title: e.querySelector('h3').textContent, entries: [...e.querySelectorAll('[data-entry]')].map((b) => b.dataset.entry) })))
  const fly = await page.$eval('.flyout', (e) => { const r = e.getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height, inView: r.left >= 0 && r.top >= 0 && r.right <= innerWidth + 0.5 && r.bottom <= innerHeight + 0.5 } })
  await page.screenshot({ path: `${outDir}/classroom-flyout-${w}x${h}.png` })
  report.push({ size: `${w}x${h}`, dir, groups, dockBox, rootOverflow, sections, flyout: fly })
  await ctx.close()
}

// Arabic teacher journey at 1912x897
{
  const { ctx, page } = await open(1912, 897, 'ar')
  const j = []
  const step = async (name, fn) => { await fn(); await page.waitForTimeout(700); await page.screenshot({ path: `${outDir}/journey-${String(j.length + 1).padStart(2, '0')}-${name}.png` }); j.push(name) }
  const canvas = await page.$('.canvas-layer--overlay')
  const cb = await canvas.boundingBox()
  await step('pen-write', async () => {
    await page.click('.dock [data-tool="pen"]')
    await page.mouse.move(cb.x + cb.width * 0.35, cb.y + cb.height * 0.4)
    await page.mouse.down()
    for (let i = 0; i <= 20; i++) await page.mouse.move(cb.x + cb.width * (0.35 + i * 0.01), cb.y + cb.height * (0.4 + Math.sin(i / 3) * 0.05))
    await page.mouse.up()
  })
  await step('open-classroom-tools', async () => { await page.click('.dock [data-tool="teaching"]'); await page.waitForSelector('.flyout__section') })
  await step('timer-open', async () => { await page.click('[data-entry="timer"]') })
  await step('measure-ruler', async () => { await page.click('.dock [data-tool="teaching"]'); await page.click('[data-entry="ruler"]') })
  await step('calculator-open', async () => { await page.click('.dock [data-tool="teaching"]'); await page.click('[data-entry="calculator"]') })
  const pressed = await page.evaluate(() => null)
  await step('flyout-shows-active', async () => { await page.click('.dock [data-tool="teaching"]'); await page.waitForSelector('.flyout__section') })
  const active = await page.$$eval('.flyout__tile.is-active', (els) => els.map((e) => e.dataset.entry))
  await page.keyboard.press('Escape')
  await step('undo-from-topbar', async () => { await page.click('.topbar__center .icon-btn >> nth=0') })
  report.push({ journey: j, activeAfterOpening: active, pressed })
  await ctx.close()
}

await browser.close()
server.close()
fs.writeFileSync(`${outDir}/report.json`, JSON.stringify({ report, errors }, null, 2))
console.log(JSON.stringify({ errors: errors.slice(0, 10), summary: report.map((r) => r.size ? `${r.size} dir=${r.dir} groups=${r.groups.map((g) => g.id + ':' + g.n).join(',')} overflow=${r.rootOverflow} dockScroll=${r.dockBox.sw > r.dockBox.cw} flyoutInView=${r.flyout.inView} sections=${r.sections.length}` : r) }, null, 2))
