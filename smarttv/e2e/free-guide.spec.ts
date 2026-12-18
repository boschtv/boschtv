import { expect, test } from '@playwright/test'

// The free TV guide from the real guide server, through the app's own download and unpacking
// (#bench/free-guide). It needs the internet and a server that is not ours, so it only runs when asked:
//
//   FREE_GUIDE=1 npx playwright test e2e/free-guide.spec.ts

test.skip(!process.env.FREE_GUIDE, 'asks the real guide server: run with FREE_GUIDE=1')

for (const way of ['', '?way=library']) {
  test('the free guide downloads and unpacks' + (way ? ' with the library, as on an older TV' : ''), async ({ page }) => {
    await page.goto('/#bench/free-guide' + way)
    const box = page.getByTestId('free-guide')
    await expect(box).toHaveAttribute('data-programmes', /^\d+$/, { timeout: 90_000 })
    expect(Number(await box.getAttribute('data-programmes'))).toBeGreaterThan(1000)
    expect(Number(await box.getAttribute('data-channels'))).toBeGreaterThan(20)
  })
}
