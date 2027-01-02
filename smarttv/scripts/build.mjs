// Builds the app for one platform, or for all of them.
//
//   node scripts/build.mjs            every platform
//   node scripts/build.mjs webos      one platform
//
// The result in dist/<platform>/ is a folder of plain files that opens from file:// (a TV starts the
// app from its own storage, not from a web server).

import { spawnSync } from 'node:child_process'
import { cpSync, existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { prepare } from './tizen-versions.mjs'

const here = fileURLToPath(new URL('..', import.meta.url))
const ALL = ['web', 'webos', 'tizen', 'vidaa', 'desktop', 'phone']
const wanted = process.argv.slice(2)
const platforms = wanted.length > 0 ? wanted : ALL
for (const p of platforms) {
  if (!ALL.includes(p)) {
    console.error(`Unknown platform "${p}". Use one of: ${ALL.join(', ')}`)
    process.exit(1)
  }
}

// The phone app is installed straight from this build, so it takes the owner's keys fresh from Infisical, as
// tools/release.sh does for the TVs. An old local.properties would quietly leave something out, such as syncing.
// Without the Infisical command line (everybody else) it builds with what is there; KEYS=local skips it.
if (platforms.includes('phone') && !process.env.CI && process.env.KEYS !== 'local') {
  if (spawnSync('infisical', ['--version']).error) {
    console.warn('Infisical is not installed, so the keys are those in local.properties. The owner: brew install infisical (CONTRIBUTING.md).')
  } else if (spawnSync('python3', ['tools/keys.py', 'pull'], { cwd: here + '..', stdio: 'inherit' }).status !== 0) {
    console.error('No keys from Infisical, so nothing was built. To build with local.properties as it is: KEYS=local npm run build -- phone')
    process.exit(1)
  }
}

if (existsSync(here + 'scripts/gen.mjs')) {
  const gen = spawnSync(process.execPath, ['scripts/gen.mjs'], { cwd: here, stdio: 'inherit' })
  if (gen.status !== 0) process.exit(gen.status ?? 1)
}

for (const platform of platforms) {
  console.log(`\n== ${platform} ==`)
  // Vite lets one build run per project and stops a second one. A build into a folder of its own (OUT_DIR) shares
  // nothing with another, and several of those do run at once (test runs side by side), so it skips that check.
  const args = ['node_modules/vite/bin/vite.js', 'build'].concat(process.env.OUT_DIR ? ['--bypass-lock'] : [])
  const build = spawnSync(process.execPath, args, {
    cwd: here,
    stdio: 'inherit',
    env: { ...process.env, PLATFORM: platform },
  })
  if (build.status !== 0) process.exit(build.status ?? 1)

  // From file:// a script or stylesheet marked `crossorigin` is refused: the page has no origin to
  // compare with. The marks are of no use to an app that only loads its own files.
  const out = process.env.OUT_DIR ?? `dist/${platform}`
  // The phone app's page is phone.html (vite.config.ts); its shell opens index.html.
  if (platform === 'phone') renameSync(`${here}${out}/phone.html`, `${here}${out}/index.html`)
  // The owner's own service logos, never in git (vite.config.ts tells the page which there are).
  const icons = fileURLToPath(new URL('../../app/src/main/assets/icons', import.meta.url))
  if (platform === 'phone' && existsSync(icons)) cpSync(icons, `${here}${out}/logos`, { recursive: true, filter: (f) => !f.endsWith('.DS_Store') })
  const index = `${here}${out}/index.html`
  const html = readFileSync(index, 'utf8')
  const fixed = html.replace(/\s+crossorigin(="[^"]*")?/g, '')
  if (fixed !== html) writeFileSync(index, fixed)
  // The phone's shell serves the page as a site does (capacitor://), where module scripts load.
  if (platform !== 'phone' && /type="module"/.test(fixed)) {
    console.error(`${out}/index.html still has a module script: it will not load from file://`)
    process.exit(1)
  }
  // The Samsung app starts with a small script that opens the newest version it has.
  if (platform === 'tizen') await prepare(resolve(here, out))
}
