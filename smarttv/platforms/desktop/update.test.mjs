// How the desktop app replaces itself (update.js), without Electron: what it accepts, and that nothing is lost
// when a step fails. The real packages are tried in scripts/try-update.mjs.
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

const require = createRequire(import.meta.url)
const { createUpdater, download, isNewer, kindOf, readRelease, swap } = require('./update.js')

const sha = (x) => createHash('sha256').update(x).digest('hex')
const MAC = 'boschtv-mac-apple-silicon.dmg'
let dir
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'boschtv-update-'))
})
afterEach(() => rmSync(dir, { recursive: true, force: true }))

describe('what is offered', () => {
  const release = (over = {}) => ({ version: '2.50.0', notes: 'New', files: { [MAC]: { sha256: sha('x') } }, ...over })

  it('only a newer version, with a sha256 for this computer', () => {
    expect(readRelease(release(), MAC, '2.49.2')).toEqual({ version: '2.50.0', sha256: sha('x'), notes: 'New' })
    expect(readRelease(release(), MAC, '2.50.0')).toBeNull()
    expect(readRelease(release(), MAC, '2.51.0')).toBeNull()
    expect(readRelease(release(), 'boschtv-windows.exe', '2.49.2')).toBeNull()
    expect(readRelease(release({ files: { [MAC]: { sha256: 'short' } } }), MAC, '2.49.2')).toBeNull()
    for (const junk of [null, [], {}, 'x']) expect(readRelease(junk, MAC, '2.49.2')).toBeNull()
  })

  it('no version that would lead to another address', () => {
    for (const version of ['9/../../other', '9.0.0?x', '9', 9, '']) expect(readRelease(release({ version }), MAC, '2.49.2')).toBeNull()
  })

  it('compares versions as numbers', () => {
    expect(isNewer('2.49.10', '2.49.9')).toBe(true)
    expect(isNewer('2.49', '2.49.0')).toBe(false)
  })

  it('knows its own package', () => {
    const on = (platform, arch, env = {}, execPath = '/x') => kindOf({ platform, arch, env, execPath })
    expect(on('darwin', 'arm64').file).toBe(MAC)
    expect(on('darwin', 'x64').file).toBe('boschtv-mac-intel.dmg')
    expect(on('win32', 'x64').how).toBe('windows')
    expect(on('linux', 'x64', { APPIMAGE: '/home/a/boschtv.AppImage' }).how).toBe('appimage')
    expect(on('linux', 'x64', {}, '/opt/BoschTV/boschtv').how).toBe('deb')
    expect(on('linux', 'x64', {}, '/usr/lib/electron/electron')).toBeNull()
  })
})

describe('the download', () => {
  const answer = (body, status = 200) => async () => new Response(body, { status, headers: { 'content-length': String(body.length) } })

  it('keeps a file with the right sha256, and nothing else', async () => {
    const to = join(dir, 'a')
    const seen = []
    await download(answer('good'), 'u', sha('good'), to, (p) => seen.push(p))
    expect(readFileSync(to, 'utf8')).toBe('good')
    expect(seen.at(-1)).toBe(1)
    await expect(download(answer('evil'), 'u', sha('good'), join(dir, 'b'), () => {})).rejects.toThrow('not the file')
    await expect(download(answer('', 404), 'u', sha(''), join(dir, 'c'), () => {})).rejects.toThrow('404')
    expect(readdirSync(dir)).toEqual(['a'])
  })
})

describe('the swap', () => {
  const app = (name, text) => {
    mkdirSync(join(dir, name))
    writeFileSync(join(dir, name, 'v'), text)
    return join(dir, name)
  }

  it('puts the new one in place, and keeps the old one aside', async () => {
    const now = app('BoschTV.app', 'old')
    await swap(now, app('fresh', 'new'), join(dir, 'aside'))
    expect(readFileSync(join(now, 'v'), 'utf8')).toBe('new')
    expect(readFileSync(join(dir, 'aside', 'v'), 'utf8')).toBe('old')
  })

  it('puts the old one back when the new one cannot go there', async () => {
    const now = app('BoschTV.app', 'old')
    await expect(swap(now, join(dir, 'missing'), join(dir, 'aside'))).rejects.toThrow()
    expect(readFileSync(join(now, 'v'), 'utf8')).toBe('old')
    expect(existsSync(join(dir, 'aside'))).toBe(false)
  })
})

describe('the whole way', () => {
  const body = 'package'
  const make = (over = {}) => {
    const log = []
    const files = { 'boschtv-linux.AppImage': { sha256: sha(body) }, [MAC]: { sha256: sha(body) } }
    const updater = createUpdater({
      base: 'https://example.org/releases',
      running: '2.49.2',
      dir: join(dir, 'update'),
      fetch: async (url) => {
        log.push(url)
        return new Response(url.endsWith('.json') ? JSON.stringify({ version: '2.50.0', files }) : body)
      },
      idle: async () => log.push('idle'),
      quit: () => log.push('quit'),
      show: async () => true,
      computer: { platform: 'darwin', arch: 'arm64', env: {}, execPath: join(dir, 'AppTranslocation', 'BoschTV.app', 'Contents', 'MacOS', 'BoschTV') },
      ...over,
    })
    return { updater, log }
  }

  it('asks this release for this file; a Mac app outside Applications is refused, and can be opened by hand', async () => {
    const { updater, log } = make()
    expect(await updater.open()).toBe(false)
    expect(await updater.check()).toEqual({ version: '2.50.0', notes: null })
    expect(await updater.install(() => {}, () => {})).toEqual({ stage: 'install', message: 'the app is not in the Applications folder' })
    expect(log).toEqual(['https://example.org/releases/latest/download/desktop.json', 'https://example.org/releases/download/v2.50.0/' + MAC])
    expect(await updater.open()).toBe(true)
  })

  it('installs nothing that was not found first, and is off without an address', async () => {
    expect((await make().updater.install(() => {}, () => {})).stage).toBe('download')
    expect(make({ base: '' }).updater.enabled).toBe(false)
  })
})
