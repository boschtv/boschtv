import { expect, test } from '@playwright/test'

// The workbench with real data: logs in to the demo provider (tools/demo-provider/serve.py 8189, which
// has to be running), reads its catalog and shows a screen on its own. See src/workbench.tsx.

test('a bench logs in to the demo provider, reads its catalog and draws with it', async ({ page }) => {
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(String(e)))
  await page.goto('/#bench/row')

  const focused = page.locator('[data-focused]')
  await expect(focused).toHaveCount(1, { timeout: 20_000 })
  const first = await focused.getAttribute('data-key')
  expect(first).toBeTruthy()

  await page.keyboard.press('ArrowRight')
  await expect.poll(() => focused.getAttribute('data-key')).not.toBe(first)
  expect(errors).toEqual([])
})

test('an unknown bench lists the ones there are', async ({ page }) => {
  await page.goto('/#bench/nothing-by-this-name')
  await expect(page.locator('[data-bench-note]')).toContainText('#bench/row')
})
