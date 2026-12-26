import { expect, test } from '@playwright/test'
import { clickPage, drawPath, forceQuit, launch, pageObjects, run, updateDrawing, type Launched, MOD } from './helpers'

let t: Launched
test.afterEach(async () => { if (t) await forceQuit(t.app) })

test('refines selected vector ink, retains dots and restores via UI', async () => {
  t = await launch()
  const { page } = t
  await updateDrawing(page, 'pen', { style: 'pen', width: 4 })
  await page.locator('[data-tool="pen"]').click()
  await drawPath(page, Array.from({ length: 28 }, (_, i): [number, number] => [250 + i * 10, 350 + (i % 2 ? 3 : -3)]))
  await clickPage(page, 370, 300)
  const before = await pageObjects(page)
  expect(before).toHaveLength(2)
  await page.locator('[data-tool="select"]').click()
  await run(page, 'edit.selectAll')
  await page.getByTestId('ink-refine').click()
  const after = await pageObjects(page)
  expect(after[0].rawPoints).toEqual(before[0].points)
  expect(after[0].points).not.toEqual(before[0].points)
  expect(after[1]).toEqual(before[1])
  await page.keyboard.press(MOD + '+Z')
  expect(await pageObjects(page)).toEqual(before)
  await run(page, 'edit.selectAll')
  await page.getByTestId('ink-refine').click()
  await page.getByTestId('ink-restore').click()
  expect(await pageObjects(page)).toEqual(before)
})
