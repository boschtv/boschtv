import type { Page } from '@playwright/test'

/**
 * Moves the mouse the way a hand does, so the app takes the pointer as in use. A pointer that was never
 * moved, or that lies where it lay when a button of the remote was last pressed, is asleep: it selects
 * nothing, and a click only brings it back (src/kit/focus/engine.ts). A test that clicks with the mouse
 * calls this first, and again after every key it presses.
 */
export async function wakePointer(page: Page): Promise<void> {
  await page.mouse.move(8, 8)
  await page.mouse.move(90, 70, { steps: 4 })
}
