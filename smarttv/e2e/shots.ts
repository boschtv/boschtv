import { mkdirSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

/**
 * The folder a test file saves its pictures of the screen in, to look at after a run:
 * `test-results/shots/<group>/` (not kept in git; Playwright empties `test-results/` when a run starts).
 *
 *     const SHOTS = shots('browse')
 *     await page.screenshot({ path: SHOTS + 'grid.png' })
 */
export function shots(group: string): string {
  const dir = fileURLToPath(new URL(`../test-results/shots/${group}/`, import.meta.url))
  mkdirSync(dir, { recursive: true })
  return dir
}
