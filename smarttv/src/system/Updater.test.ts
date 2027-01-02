import { describe, expect, it } from 'vitest'
import type { Http } from '../kit/http'
import { UpdateRefused, type SelfUpdate } from '../platform/Platform'
import { isNewer, readList, Updater, UpdaterAvailable, UpdaterFailed, UpdaterInstalling, UpdaterRefused, UpdaterState, UpdaterUpToDate } from './Updater'

const SHA = 'a'.repeat(64)
const list = (version: string, sha = SHA) => ({
  packages: [
    { id: 'org.other.app', manifest: { version: '9.9.9', ipkUrl: 'x', ipkHash: { sha256: SHA } } },
    { id: 'nl.boschtv.tv', title: 'BoschTV', manifest: { version, ipkUrl: `https://example.org/v${version}/boschtv-lg.ipk`, ipkHash: { sha256: sha } } },
  ],
})

function fakeHttp(answer: () => unknown): Http & { asked: string[] } {
  const asked: string[] = []
  return {
    asked,
    json: async (url: string) => {
      asked.push(url)
      return answer()
    },
  } as unknown as Http & { asked: string[] }
}

function tv(installs: boolean, run: SelfUpdate['install'] = async () => {}): SelfUpdate & { opened: number } {
  const t = {
    installs,
    opened: 0,
    install: run,
    openStore: async () => {
      t.opened++
      return true
    },
  }
  return t
}

describe('isNewer', () => {
  it('compares version names part by part, as numbers', () => {
    expect(isNewer('2.34.0', '2.33.0')).toBe(true)
    expect(isNewer('2.33.10', '2.33.9')).toBe(true)
    expect(isNewer('3.0', '2.99.99')).toBe(true)
    expect(isNewer('2.33.0', '2.33.0')).toBe(false)
    expect(isNewer('2.33', '2.33.0')).toBe(false)
    expect(isNewer('2.32.9', '2.33.0')).toBe(false)
  })
})

describe('readList', () => {
  it('finds this app in a Homebrew Channel list', () => {
    expect(readList(list('2.34.0'))).toEqual({ versionName: '2.34.0', ipk: 'https://example.org/v2.34.0/boschtv-lg.ipk', sha256: SHA })
  })
  it('gives null for a list without it, or without a usable sha256', () => {
    expect(readList({ packages: [] })).toBeNull()
    expect(readList(null)).toBeNull()
    expect(readList({})).toBeNull()
    expect(readList(list('2.34.0', 'short'))).toBeNull()
  })
  it('reads the list the repo publishes', async () => {
    const { readFileSync } = await import('node:fs')
    const published = JSON.parse(readFileSync(new URL('../../../docs/install/lg.json', import.meta.url), 'utf8'))
    const found = readList(published)
    expect(found).not.toBeNull()
    expect(found!.ipk).toContain('/boschtv-lg.ipk')
  })
})

describe('Updater', () => {
  it('is off without a list address or without a way to take a new version', () => {
    expect(new Updater(fakeHttp(() => null), tv(true), '', '2.33.0').enabled).toBe(false)
    expect(new Updater(fakeHttp(() => null), null, 'https://l', '2.33.0').enabled).toBe(false)
    expect(new Updater(fakeHttp(() => null), tv(true), 'https://l', '2.33.0').enabled).toBe(true)
  })

  it('offers a newer version, and nothing for the same one', async () => {
    let version = '2.34.0'
    const u = new Updater(fakeHttp(() => list(version)), tv(true), 'https://l/lg.json', '2.33.0')
    await u.check(true)
    expect(u.state.value).toBeInstanceOf(UpdaterAvailable)
    expect((u.state.value as UpdaterAvailable).versionName).toBe('2.34.0')
    version = '2.33.0'
    await u.check(true)
    expect(u.state.value).toBeInstanceOf(UpdaterUpToDate)
  })

  it('asks past caches, and at most once every few hours unless forced', async () => {
    let now = 100_000_000
    const http = fakeHttp(() => list('2.33.0'))
    const u = new Updater(http, tv(true), 'https://l/lg.json', '2.33.0', () => now)
    await u.check()
    await u.check()
    expect(http.asked.length).toBe(1)
    expect(http.asked[0]).toBe('https://l/lg.json?t=100000000')
    now += 3 * 3600_000
    await u.check()
    expect(http.asked.length).toBe(2)
    await u.check(true)
    expect(http.asked.length).toBe(3)
  })

  it('stays quiet when a background check fails, and says so when asked for', async () => {
    const u = new Updater(fakeHttp(() => { throw new Error('offline') }), tv(true), 'https://l', '2.33.0')
    await u.check()
    expect(u.state.value).toBe(UpdaterState.Idle)
    await u.check(true)
    expect(u.state.value).toBeInstanceOf(UpdaterFailed)
  })

  it('installs on LG: downloading, then installing', async () => {
    const seen: string[] = []
    const lg = tv(true, async (url, sha, progress, onInstalling) => {
      seen.push(url, sha)
      progress(0.5)
      seen.push(String((u.state.value as { progress?: number }).progress))
      onInstalling()
    })
    const u = new Updater(fakeHttp(() => list('2.34.0')), lg, 'https://l', '2.33.0')
    await u.check(true)
    await u.install()
    expect(seen).toEqual(['https://example.org/v2.34.0/boschtv-lg.ipk', SHA, '0.5'])
    expect(u.state.value).toBeInstanceOf(UpdaterInstalling)
  })

  it('offers Homebrew Channel when the TV refuses', async () => {
    const lg = tv(true, async () => {
      throw new UpdateRefused('install', '-1: not allowed')
    })
    const u = new Updater(fakeHttp(() => list('2.34.0')), lg, 'https://l', '2.33.0')
    await u.check(true)
    await u.install()
    expect(u.state.value).toBeInstanceOf(UpdaterRefused)
    expect((u.state.value as UpdaterRefused).versionName).toBe('2.34.0')
    expect(await u.openStore()).toBe(true)
    expect(lg.opened).toBe(1)
  })

  it('only names the new version on Samsung', async () => {
    let installed = false
    const samsung = tv(false, async () => {
      installed = true
    })
    const u = new Updater(fakeHttp(() => list('2.34.0')), samsung, 'https://l', '2.33.0')
    expect(u.installs).toBe(false)
    await u.check(true)
    await u.install()
    expect(installed).toBe(false)
    expect(u.state.value).toBeInstanceOf(UpdaterAvailable)
  })
})

describe('on Samsung, by itself', () => {
  const samsung = (fetchNext: NonNullable<SelfUpdate['fetchNext']>) => {
    const http = fakeHttp(() => list('9.0.0'))
    return { http, u: new Updater(http, { ...tv(false), fetchNext }, 'https://x/lg.json', '2.33.0') }
  }

  it('downloads without a question, and does not look at the LG list', async () => {
    const seen: string[] = []
    const { http, u } = samsung(async (progress) => {
      progress('2.34.0', 0.5)
      seen.push(u.state.value.kind)
      return { found: 'ready', versionName: '2.34.0' }
    })
    expect(u.byItself).toBe(true)
    await u.check()
    expect(seen).toEqual(['fetching'])
    expect(u.state.value).toMatchObject({ kind: 'ready', versionName: '2.34.0' })
    expect(http.asked).toEqual([])
  })

  it('tells what else it found', async () => {
    for (const [found, kind] of [['nothing', 'upToDate'], ['broken', 'wentBack'], ['reinstall', 'available']] as const) {
      const { u } = samsung(async () => (found === 'nothing' ? { found } : { found, versionName: '2.34.0' }))
      await u.check()
      expect(u.state.value.kind).toBe(kind)
    }
  })

  it('a failure is only told to who asked, and a version that is ready stays ready', async () => {
    let ok = false
    const { u } = samsung(async () => {
      if (!ok) throw new Error('offline')
      return { found: 'ready', versionName: '2.34.0' }
    })
    await u.check()
    expect(u.state.value.kind).toBe('idle')
    await u.check(true)
    expect(u.state.value).toBeInstanceOf(UpdaterFailed)
    ok = true
    await u.check(true)
    ok = false
    ;(u as unknown as { lastCheck: number }).lastCheck = 0
    await u.check()
    expect(u.state.value.kind).toBe('ready')
  })
})
