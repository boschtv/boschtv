import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { readdir, readFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { test } from 'node:test'
import { build, link, pin, slug } from './build.mjs'

const dist = fileURLToPath(new URL('dist/', import.meta.url))
await build()

test('the list LG TVs read is in the site, unchanged', async () => {
  const read = async (path) => JSON.parse(await readFile(new URL(path, import.meta.url), 'utf8'))
  assert.deepEqual(await read('dist/lg.json'), await read('../docs/install/lg.json'))
})

test('headings and links from the guides', () => {
  assert.equal(slug('Part 1: switch on Developer Mode on the TV'), 'part-1-switch-on-developer-mode-on-the-tv')
  assert.equal(link('google-tv.md#update'), '../google-tv/#update')
  assert.equal(link('README.md'), '../../#install')
  assert.equal(link('../../FEATURES.md'), 'https://github.com/boschtv/boschtv/blob/main/FEATURES.md')
})

test('downloads come from the last release that has them', () => {
  const latest = 'https://github.com/boschtv/boschtv/releases/latest/download/'
  assert.equal(pin(latest + 'boschtv-windows.exe', '1.2.3'), 'https://github.com/boschtv/boschtv/releases/download/v1.2.3/boschtv-windows.exe')
  assert.equal(pin(latest + 'boschtv.apk', '1.2.3'), latest + 'boschtv.apk')
})

test('every link and file inside the site exists', async () => {
  const pages = (await readdir(dist, { recursive: true })).filter((f) => f.endsWith('.html') && f !== '404.html')
  assert.equal(pages.length, 6)
  for (const page of pages) {
    const html = await readFile(join(dist, page), 'utf8')
    const found = [...html.matchAll(/(?:href|src|poster)="([^"]+)"/g)].map((m) => m[1])
    for (const m of html.matchAll(/srcset="([^"]+)"/g)) found.push(...m[1].split(',').map((s) => s.trim().split(' ')[0]))
    for (const url of found.filter((u) => !/^(https?:|data:|mailto:)/.test(u))) {
      const [path, hash] = url.split('#')
      let file = path ? join(dist, dirname(page), path) : join(dist, page)
      if (path.endsWith('/') || path === '.') file = join(file, 'index.html')
      assert.ok(existsSync(file), `${page}: ${url}`)
      if (hash) assert.ok((await readFile(file, 'utf8')).includes(`id="${hash}"`), `${page}: no #${hash}`)
    }
  }
})
