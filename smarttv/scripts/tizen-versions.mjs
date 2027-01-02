// The Samsung app opens the newest version it has: the one in its package, or one it downloaded (src/boot/).
//
//   prepare(dist)              turns a Tizen build into one that starts with the starter: boot.js, files.js (what
//                              is in the package) and an index.html that loads only those two
//   writeUpdate(dist, folder)  the same version as the website offers it to TVs: update.json and files/

import { createHash } from 'node:crypto'
import { copyFileSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { extname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { build } from 'vite'

const root = fileURLToPath(new URL('..', import.meta.url))
const properties = (name) => new RegExp(`^${name}=(.*)$`, 'm').exec(readFileSync(join(root, '../version.properties'), 'utf8'))[1].trim()
const BOOT = Number(/^export const BOOT = (\d+)$/m.exec(readFileSync(join(root, 'src/boot/versions.ts'), 'utf8'))[1])

/** The app's own files, as one code base refers to them: fonts by way of the starter, which knows the downloaded ones. */
export function throughStarter(code) {
  const out = code.replace(/new URL\(`\.\.\/([^`$]+\.woff2)`,\w+\.meta\.url\)\.href/g, 'boschtvStarter.file(`$1`)')
  const left = /new URL\([^)]*meta\.url\)/.exec(out)
  if (left) throw new Error(`${left[0]}: a file the starter would not find in a downloaded version (scripts/tizen-versions.mjs)`)
  return out
}

/** The page's two scripts, as @vitejs/plugin-legacy writes them. */
export function scriptsOf(html) {
  const polyfills = /<script[^>]*id="vite-legacy-polyfill"[^>]*src="\.\/([^"]+)"[^>]*><\/script>/.exec(html)
  const entry = /<script[^>]*id="vite-legacy-entry"[^>]*data-src="\.\/([^"]+)"[^>]*>[^<]*<\/script>/.exec(html)
  if (!polyfills || !entry) throw new Error('index.html does not have the two scripts the starter replaces (scripts/tizen-versions.mjs)')
  return { polyfills: polyfills[1], entry: entry[1], page: html.replace(polyfills[0], '<script src="files.js"></script>').replace(entry[0], '<script src="boot.js"></script>') }
}

function manifest(dist, entry, polyfills) {
  const files = {}
  for (const f of readdirSync(dist, { recursive: true }).map(String).sort()) {
    // Of the scripts only what the app itself runs: the others are the workbench (src/workbench.tsx).
    const wanted = extname(f) === '.js' ? f === entry || f === polyfills : ['.svg', '.woff2'].includes(extname(f))
    if (!wanted) continue
    const bytes = readFileSync(join(dist, f))
    files[f] = [createHash('sha256').update(bytes).digest('hex'), bytes.length]
  }
  return { boot: BOOT, versionCode: Number(properties('versionCode')), versionName: properties('versionName'), entry, polyfills, files }
}

export async function prepare(dist) {
  const index = join(dist, 'index.html')
  const { page, entry, polyfills } = scriptsOf(readFileSync(index, 'utf8'))
  for (const f of readdirSync(join(dist, 'assets'))) {
    const path = join(dist, 'assets', f)
    if (f.endsWith('.js')) writeFileSync(path, throughStarter(readFileSync(path, 'utf8')))
  }
  await build({
    configFile: false,
    root,
    logLevel: 'warn',
    publicDir: false,
    build: {
      outDir: dist,
      emptyOutDir: false,
      target: 'chrome53',
      lib: { entry: join(root, 'src/boot/boot.ts'), formats: ['iife'], name: 'boschtvBoot', fileName: () => 'boot.js' },
    },
  })
  writeFileSync(join(dist, 'files.js'), `window.boschtvPackage=${JSON.stringify(manifest(dist, entry, polyfills))}\n`)
  writeFileSync(index, page)
}

export function writeUpdate(dist, folder) {
  const m = JSON.parse(readFileSync(join(dist, 'files.js'), 'utf8').replace(/^window\.boschtvPackage=/, ''))
  rmSync(folder, { recursive: true, force: true })
  mkdirSync(join(folder, 'files'), { recursive: true })
  for (const [path, [hash]] of Object.entries(m.files)) copyFileSync(join(dist, path), join(folder, 'files', hash + extname(path)))
  writeFileSync(join(folder, 'update.json'), JSON.stringify(m) + '\n')
}
