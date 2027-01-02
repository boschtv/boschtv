import 'fake-indexeddb/auto'
import { createHash } from 'node:crypto'
import { IDBFactory } from 'fake-indexeddb'
import { beforeEach, describe, expect, it } from 'vitest'
import { FILES, keys, openStore, VERSIONS } from '../boot/store'
import { opened, parseState, pick, STATE_KEY, type Manifest, type State } from '../boot/versions'
import { fetchNext, readManifest, type UpdateEnv } from './tizenUpdate'
import type { NextVersion } from './Platform'

const sha = (text: string) => createHash('sha256').update(text).digest('hex')
const LIST = 'https://example.org/samsung/update.json'

/** A version whose files are these texts. */
function version(code: number, files: Record<string, string>, boot = 1): { m: Manifest; files: Record<string, string> } {
  const all: Record<string, string> = { 'assets/p.js': 'polyfills', [`assets/i-${code}.js`]: 'code ' + code, ...files }
  const listed: Manifest['files'] = {}
  for (const p of Object.keys(all)) listed[p] = [sha(all[p]!), all[p]!.length]
  return { m: { boot, versionCode: code, versionName: '2.' + code, entry: `assets/i-${code}.js`, polyfills: 'assets/p.js', files: listed }, files: all }
}

const font = (text: string) => ({ 'gen/fonts/a.woff2': text })
const pkg = version(10, font('font'))

interface Tv {
  asked: string[]
  site: { m: Manifest; files: Record<string, string> }
  wrong: Record<string, string>
  state(): State
  restart(works?: boolean): number
  env: UpdateEnv
  look(): Promise<NextVersion>
}

function tv(): Tv {
  const disk: Record<string, string> = {}
  const asked: string[] = []
  const t: Tv = {
    asked,
    site: version(10, {}),
    /** What the website gives instead of the file itself. */
    wrong: {},
    state: () => parseState(disk[STATE_KEY] ?? null),
    /** The app is closed and opened; [works]: and it says that it opened. */
    restart(works = true) {
      const p = pick(t.state(), 10)
      t.env.starter.running = p.run ? p.run.code : 10
      disk[STATE_KEY] = JSON.stringify(works && p.run ? opened(p.state, p.run.code) : p.state)
      return t.env.starter.running
    },
    env: {
      starter: { boot: 1, package: pkg.m, running: 10, file: (p: string) => p, opened() {}, failed() {} },
      list: LIST,
      storage: { getItem: (k: string) => disk[k] ?? null, setItem: (k: string, v: string) => void (disk[k] = v) },
      now: () => 5,
      async fetch(url: string) {
        if (url === LIST + '?t=5') return new Response(JSON.stringify(t.site.m))
        asked.push(url)
        for (const p of Object.keys(t.site.files)) {
          const text = t.site.files[p]!
          if (url === 'https://example.org/samsung/files/' + sha(text) + p.slice(p.lastIndexOf('.'))) return new Response(t.wrong[p] ?? text)
        }
        return new Response('', { status: 404 })
      },
    },
    look: () => fetchNext(t.env, () => {}),
  }
  return t
}

async function stored(store: string) {
  const db = await openStore()
  const k = await keys(db, store)
  db.close()
  return k
}

beforeEach(() => {
  globalThis.indexedDB = new IDBFactory()
})

describe('a newer version on Samsung', () => {
  it('is not there', async () => {
    const t = tv()
    expect(await t.look()).toEqual({ found: 'nothing' })
    expect(t.asked).toEqual([])
  })

  it('is downloaded, only what the package does not have, and opens at the next start', async () => {
    const t = tv()
    t.site = version(11, font('font'))
    expect(await t.look()).toEqual({ found: 'ready', versionName: '2.11' })
    expect(t.asked).toEqual([`https://example.org/samsung/files/${sha('code 11')}.js`])
    expect(t.restart()).toBe(11)
    expect(await t.look()).toEqual({ found: 'nothing' })
  })

  it('brings a changed font along', async () => {
    const t = tv()
    t.site = version(11, font('other font'))
    await t.look()
    expect(t.asked).toHaveLength(2)
    expect(await stored(FILES)).toContain(sha('other font'))
  })

  it('is not downloaded twice', async () => {
    const t = tv()
    t.site = version(11, {})
    await t.look()
    t.asked.length = 0
    expect(await t.look()).toEqual({ found: 'ready', versionName: '2.11' })
    expect(t.asked).toEqual([])
  })

  it('is not used when a file is not what was published, and a next try only gets the rest', async () => {
    const t = tv()
    t.site = version(11, font('other font'))
    t.wrong['gen/fonts/a.woff2'] = 'evil  font'
    await expect(t.look()).rejects.toThrow('not the file that was published')
    expect(t.state().next).toBeUndefined()
    expect(t.restart()).toBe(10)
    t.wrong = {}
    t.asked.length = 0
    expect((await t.look()).found).toBe('ready')
    expect(t.asked).toHaveLength(1)
  })

  it('leaves everything as it was when the disk is full', async () => {
    const t = tv()
    t.site = version(11, {})
    const put = IDBObjectStore.prototype.put
    IDBObjectStore.prototype.put = function () {
      throw new DOMException('full', 'QuotaExceededError')
    }
    try {
      await expect(t.look()).rejects.toThrow()
    } finally {
      IDBObjectStore.prototype.put = put
    }
    expect(t.restart()).toBe(10)
    expect((await t.look()).found).toBe('ready')
  })

  it('is left alone once it did not work here, until the one after it', async () => {
    const t = tv()
    t.site = version(11, {})
    await t.look()
    for (let i = 0; i < 3; i++) expect(t.restart(false)).toBe(11)
    expect(t.restart()).toBe(10)
    expect(await t.look()).toEqual({ found: 'broken', versionName: '2.11' })
    t.site = version(12, {})
    expect((await t.look()).found).toBe('ready')
    expect(t.restart()).toBe(12)
  })

  it('asks to be installed by hand when the package is too old for it', async () => {
    const t = tv()
    t.site = version(11, {}, 2)
    expect(await t.look()).toEqual({ found: 'reinstall', versionName: '2.11' })
    expect(t.asked).toEqual([])
  })

  it('keeps the version that runs and the one that waits, and cleans up the others', async () => {
    const t = tv()
    for (const code of [11, 12, 13]) {
      t.site = version(code, font('font ' + code))
      await t.look()
      if (code < 13) expect(t.restart()).toBe(code)
    }
    expect(await stored(VERSIONS)).toEqual([12, 13])
    expect((await stored(FILES)).length).toBe(4)
    t.restart()
    await t.look()
    expect(await stored(VERSIONS)).toEqual([13])
  })
})

it('reads only a list of files inside the package', () => {
  const { m } = version(11, {})
  expect(readManifest(m)).toBe(m)
  const with1 = (path: string, f: unknown = [sha('x'), 1]) => ({ ...m, files: { ...m.files, [path]: f } })
  for (const bad of [null, {}, [], { ...m, entry: 'x.js' }, with1('../a.js'), with1('/a.js'), with1('a/../b.js'), with1('a.html'), with1('a.js', ['x', 1]), with1('a.js', null)])
    expect(() => readManifest(bad)).toThrow()
})
