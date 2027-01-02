import { createHash } from 'node:crypto'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { basename, relative } from 'node:path'
import { fileURLToPath } from 'node:url'
import legacy from '@vitejs/plugin-legacy'
import react from '@vitejs/plugin-react'
import autoprefixer from 'autoprefixer'
import { defineConfig } from 'vitest/config'
import { devProxy } from './scripts/dev-proxy.mjs'
import { dpUnits } from './scripts/postcss-dp.mjs'
import { androidLines } from './scripts/postcss-lines.mjs'
import { fontWeights } from './scripts/postcss-weight.mjs'

const here = fileURLToPath(new URL('.', import.meta.url))
const repo = fileURLToPath(new URL('..', import.meta.url))

/** Reads a .properties file, the format of the Android build's own settings. */
function properties(path: string): Record<string, string> {
  const out: Record<string, string> = {}
  if (!existsSync(path)) return out
  for (const line of readFileSync(path, 'utf8').split(/\r?\n/)) {
    const at = line.indexOf('=')
    if (at > 0 && !line.trimStart().startsWith('#')) out[line.slice(0, at).trim()] = line.slice(at + 1).trim()
  }
  return out
}

const PLATFORMS = ['web', 'webos', 'tizen', 'vidaa', 'desktop', 'phone']
const platform = process.env.PLATFORM ?? 'web'
if (!PLATFORMS.includes(platform)) throw new Error(`PLATFORM must be one of ${PLATFORMS.join(', ')}, not "${platform}"`)

// One version for every platform: the Android app's.
const version = properties(repo + 'version.properties')
// Keys come from the environment or from the git-ignored local.properties, as in the Android build.
const local = properties(repo + 'local.properties')
const secret = (env: string, key: string) => process.env[env] ?? local[key] ?? ''
// Where the LG and Samsung app looks for a new version (system/Updater.ts): the app list LG's Homebrew Channel
// reads (docs/install/lg.json, rewritten by tools/release.sh), in the repo the Android build updates from. Its
// update.url (https://github.com/<owner>/<repo>/releases/latest/download/update.json) names that repo; a build
// without one, or with an address elsewhere, does not look. UPDATE_LIST overrides it (empty: off).
function updateList(): string {
  if (process.env.UPDATE_LIST !== undefined) return process.env.UPDATE_LIST
  const m = /^https:\/\/github\.com\/([^/]+\/[^/]+)\/releases\//.exec(local['update.url'] ?? '')
  return m ? `https://raw.githubusercontent.com/${m[1]}/main/docs/install/lg.json` : ''
}
// The same repo's website carries the files the Samsung app updates itself with (.github/workflows/website.yml).
// SAMSUNG_UPDATES overrides the address (empty: off).
function samsungUpdates(): string {
  if (process.env.SAMSUNG_UPDATES !== undefined) return process.env.SAMSUNG_UPDATES
  const m = /^https:\/\/raw\.githubusercontent\.com\/([^/]+)\/([^/]+)\//.exec(updateList())
  return m ? `https://${m[1].toLowerCase()}.github.io/${m[2]}/samsung/update.json` : ''
}

// OUT_DIR and PORT let two people (or two test runs) build and serve side by side without
// overwriting each other's dist/web.
const outDir = process.env.OUT_DIR ?? `dist/${platform}`
const previewPort = Number(process.env.PORT ?? 5184)
// The old-browser lab (tools/engines) reaches this Mac under this name from inside Docker.
const allowedHosts = ['host.docker.internal']
// Text in fonts made for each size, as wide as on Android (scripts/gen/fonts.mjs). TEXT_GRID=0: as before.
const textGrid = process.env.TEXT_GRID !== '0'
// The phone app is a page of its own (phone.html, src/phone/), with the same data, player and texts as the TV
// app. The build names it index.html again (scripts/build.mjs), as an app shell expects.
const page = platform === 'phone' ? 'phone.html' : 'index.html'

// The owner's own logos of the streaming services (git-ignored, as in the Android build): the phone's build takes
// them along (scripts/build.mjs copies them). Without them it shows TMDB's.
const icons = repo + 'app/src/main/assets/icons'
const ownLogos = platform === 'phone' && existsSync(icons) ? readdirSync(icons).filter((f) => /^[a-z]+\.(png|webp|jpg|svg)$/.test(f)).sort() : []

export default defineConfig({
  // Relative addresses: a TV opens the app from its own files, not from a web server.
  base: './',
  define: {
    __PLATFORM__: JSON.stringify(platform),
    __VERSION_NAME__: JSON.stringify(version.versionName ?? '0.0.0'),
    __VERSION_CODE__: JSON.stringify(Number(version.versionCode ?? 0)),
    __TMDB_TOKEN__: JSON.stringify(secret('TMDB_TOKEN', 'tmdb.token')),
    __OPENSUBTITLES_KEY__: JSON.stringify(secret('OPENSUBTITLES_API_KEY', 'opensubtitles.apiKey')),
    __SYNC_URL__: JSON.stringify(secret('SYNC_URL', 'sync.url')),
    __SYNC_APP_KEY__: JSON.stringify(secret('SYNC_APP_KEY', 'sync.appKey')),
    __UPDATE_LIST__: JSON.stringify(updateList()),
    __SAMSUNG_UPDATES__: JSON.stringify(samsungUpdates()),
    __TEXT_GRID__: JSON.stringify(textGrid),
    __OWN_LOGOS__: JSON.stringify(ownLogos),
  },
  plugins: [
    react(),
    // 2018 TVs run Chromium 53. The build is translated for it and written as classic scripts,
    // because a TV loads the app from file:// where module scripts do not load.
    // A phone's engine is a current one: its build stays as it is written, smaller and faster.
    platform === 'phone' ? null : legacy({ targets: ['chrome >= 53'], renderModernChunks: false }),
    devProxy(),
  ],
  // What the household's devices share is written once, for the server's tests and every app (sync/format). Its
  // libraries are this app's own.
  resolve: { dedupe: ['fflate', '@stablelib/aes', '@stablelib/gcm', '@stablelib/hmac', '@stablelib/pbkdf2', '@stablelib/sha256', '@stablelib/x25519'] },
  css: {
    modules: {
      // Home.module.css + .tile -> Home_tile_x1Yz: readable in the inspector, unique per file.
      generateScopedName(local: string, file: string) {
        const name = basename(file.split('?')[0]!).replace(/\.module\.\w+$/, '')
        const hash = createHash('md5').update(relative(here, file.split('?')[0]!)).digest('hex').slice(0, 4)
        return `${name}_${local}_${hash}`
      },
    },
    postcss: { plugins: [fontWeights({ grid: textGrid }), androidLines(), dpUnits(), autoprefixer()] },
  },
  build: {
    outDir,
    // iOS by its own name: Safari on a Mac needs less, and the build leaves out what only an iPhone needs.
    ...(platform === 'phone' ? { target: ['ios16', 'safari16', 'chrome107'] } : {}),
    rollupOptions: { input: here + page },
    emptyOutDir: true,
    assetsInlineLimit: 0,
    sourcemap: false,
    chunkSizeWarningLimit: 4000,
  },
  // The list of film series is the Android app's own file (App.ts).
  server: { host: '127.0.0.1', port: 5183, allowedHosts, fs: { allow: [here, repo + 'app/src/main/assets', repo + 'sync/format'] } },
  preview: { host: '127.0.0.1', port: previewPort, allowedHosts },
  test: {
    include: ['src/**/*.test.{ts,tsx}', 'scripts/**/*.test.mjs', 'platforms/desktop/*.test.mjs'],
    environment: 'node',
    restoreMocks: true,
    css: { modules: { classNameStrategy: 'non-scoped' } },
  },
})
