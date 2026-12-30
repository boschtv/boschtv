import { describe, expect, it } from 'vitest'
import { Country } from '../core/Country'
import { ContentPrefs, TvCountry } from '../core/Taxonomy'
import { Language } from '../core/Language'
import { MemoryStorage, Prefs } from './Prefs'
import { Source } from './xtream/Xtream'

const make = (storage = new MemoryStorage(), now = { t: 1_000_000 }) => ({ storage, now, prefs: new Prefs(storage, () => now.t) })
const src = (n: string) => new Source('http://' + n + '.example', 'u' + n, 'p' + n)
const tick = () => new Promise((r) => setTimeout(r, 0))

describe('Prefs defaults', () => {
  it('start as the Kotlin defaults', async () => {
    const { prefs } = make()
    expect(prefs.profile.value).toBeNull()
    expect(prefs.source.value.isConfigured).toBe(false)
    expect(prefs.content.value.storedLanguages).toBe('DUTCH,FLEMISH,ENGLISH')
    expect(prefs.content.value.storedTv).toBe('NL,BE,UK:sport')
    expect(prefs.content.value.home).toBe(Language.DUTCH)
    expect(prefs.account.value).toEqual({ expiresAt: null, maxConnections: 1, trial: false, problem: null })
    expect(prefs.previews.value).toEqual([true, true])
    expect(prefs.sleepCheck.value).toBe(true)
    expect(await prefs.liveExt()).toBe('ts')
    expect(await prefs.lastChannel()).toEqual([null, null])
    expect(await prefs.startOnLive()).toBe(false)
    expect(await prefs.lastSyncNow()).toBe(0)
    expect(await prefs.matchAlerts()).toBe('')
    expect(prefs.activeSubscription.value).toBe(0)
    expect(prefs.subscriptions.value).toEqual([])
  })

  it('catalogFormat: older catalogs made by 2.8.0 or later count as format 1', async () => {
    const { prefs } = make()
    expect(await prefs.catalogFormat()).toBe(0)
    await prefs.markSynced(7)
    expect(await prefs.catalogFormat()).toBe(7)
  })
})

describe('Prefs saving', () => {
  it('keeps what was set after a restart, under the same key names', async () => {
    const a = make()
    await a.prefs.saveProfile(3)
    await a.prefs.saveSource(src('a'))
    await a.prefs.setPreviews(false, true)
    await a.prefs.saveContent(new ContentPrefs([Language.GERMAN, Language.PERSIAN], [new TvCountry(Country.GERMANY), new TvCountry(Country.IRAN, true)]))
    expect(a.storage.getItem('boschtv.profile')).toBe('3')
    expect(a.storage.getItem('boschtv.host')).toBe('http://a.example')
    expect(a.storage.getItem('boschtv.previews')).toBe('false')
    const b = new Prefs(a.storage)
    expect(b.profile.value).toBe(3)
    expect(b.source.value).toEqual(src('a'))
    expect(b.previews.value).toEqual([false, true])
    expect(b.content.value.home).toBe(Language.GERMAN)
    expect(b.content.value.storedLanguages).toBe('GERMAN,PERSIAN')
    expect(b.content.value.storedTv).toBe('DE,IR:sport')
  })

  it('tells listeners only when what they read changed', async () => {
    const { prefs } = make()
    const heard: Array<number | null> = []
    prefs.profile.subscribe((p) => heard.push(p))
    const sources: string[] = []
    prefs.source.subscribe((s) => sources.push(s.host))
    await prefs.saveProfile(2)
    await prefs.saveProfile(2)
    await prefs.saveSyncReport('x')
    await prefs.saveProfile(5)
    await prefs.saveSource(src('a'))
    await prefs.saveSource(src('a'))
    expect(heard).toEqual([2, 5])
    expect(sources).toEqual(['http://a.example'])
  })

  it('keeps going in memory when the storage is full', async () => {
    const storage = new MemoryStorage()
    storage.setItem = () => {
      throw new DOMException('full', 'QuotaExceededError')
    }
    const { prefs } = make(storage)
    await prefs.saveProfile(4)
    expect(prefs.profile.value).toBe(4)
    expect(prefs.saveProblem).not.toBeNull()
  })

  it('ignores keys of other apps in the same storage', () => {
    const s = new MemoryStorage()
    s.setItem('other.profile', '9')
    expect(new Prefs(s).profile.value).toBeNull()
  })
})

describe('Prefs account, sync marks and update snooze', () => {
  it('saveAccount picks ts when the account allows it, and removes the problem and zone when there is none', async () => {
    const { prefs } = make()
    const acc = { active: true, message: 'Active', expiresAt: 5000, maxConnections: 3, trial: true, formats: ['m3u8'], timezone: 'Europe/Berlin' }
    await prefs.saveAccount(acc)
    expect(await prefs.liveExt()).toBe('m3u8')
    expect(await prefs.serverZone()).toBe('Europe/Berlin')
    expect(prefs.account.value).toEqual({ expiresAt: 5000, maxConnections: 3, trial: true, problem: null })
    await prefs.saveAccount({ ...acc, active: false, message: 'Subscription has expired', formats: [], expiresAt: null, timezone: null })
    expect(await prefs.liveExt()).toBe('ts')
    expect(await prefs.serverZone()).toBeNull()
    expect(prefs.account.value.problem).toBe('Subscription has expired')
    expect(prefs.account.value.expiresAt).toBeNull()
    await prefs.setProblem(null)
    expect(prefs.account.value.problem).toBeNull()
  })

  it('snoozes an update for 24 hours', async () => {
    const { prefs, now } = make()
    expect(prefs.snoozedUpdate.value).toBeNull()
    await prefs.snoozeUpdate('2.31.0')
    expect(prefs.snoozedUpdate.value).toBe('2.31.0')
    now.t += 25 * 3600_000
    await prefs.setSleepCheck(false) // any change makes it look again
    expect(prefs.snoozedUpdate.value).toBeNull()
  })

  it('remembers marks, unfinished syncs and the first-run time', async () => {
    const { prefs, now } = make()
    expect(await prefs.syncUnfinished()).toBe(false)
    await prefs.markSyncStarted()
    expect(await prefs.syncUnfinished()).toBe(true)
    await prefs.markSynced(1)
    expect(await prefs.syncUnfinished()).toBe(false)
    expect(await prefs.lastSyncNow()).toBe(now.t)
    expect(await prefs.tmdbRulesAt()).toBe(now.t)
    now.t += 5000
    expect(await prefs.tmdbRulesAt()).toBe(now.t - 5000)
    await prefs.markGuide()
    expect(await prefs.lastGuide()).toBe(now.t)
    await prefs.unmarkGuide()
    expect(await prefs.lastGuide()).toBe(0)
    await prefs.markFreeGuide('NL1')
    await prefs.markFreeGuide('BE2', 5)
    await prefs.markFreeGuide('BE2', 7)
    expect(Array.from(await prefs.freeGuides())).toEqual([['NL1', now.t], ['BE2', 7]])
    await prefs.saveLastChannel(12, 'g')
    await prefs.saveLastFamily('0/npo1', 'h')
    expect(await prefs.lastChannel()).toEqual([12, 'h'])
    expect(await prefs.lastFamily()).toBe('0/npo1')
    await prefs.saveNotices('a\nb', 7)
    expect([await prefs.notices(), await prefs.noticesSeen()]).toEqual(['a\nb', 7])
  })
})

describe('Prefs subscriptions', () => {
  it('an old single login counts as subscription 0', () => {
    const s = new MemoryStorage()
    s.setItem('boschtv.host', 'http://a.example')
    s.setItem('boschtv.user', 'ua')
    s.setItem('boschtv.pass', 'pa')
    const prefs = new Prefs(s)
    expect(prefs.subscriptions.value.map((x) => [x.id, x.source.username])).toEqual([[0, 'ua']])
  })

  it('adds, activates (forgetting what was learned), removes and logs out', async () => {
    const { prefs } = make()
    await prefs.saveSource(src('a'))
    await prefs.markSynced(1)
    await prefs.saveLastChannel(3, 'g')
    await prefs.saveLastFamily('keep', 'g')
    expect(await prefs.addSubscription(src('b'))).toBe(1)
    expect(prefs.subscriptions.value.map((s) => s.id)).toEqual([0, 1])
    await prefs.activate(1)
    expect(prefs.source.value).toEqual(src('b'))
    expect(prefs.activeSubscription.value).toBe(1)
    expect(await prefs.lastSyncNow()).toBe(0)
    expect(await prefs.lastChannel()).toEqual([null, null])
    expect(await prefs.lastFamily()).toBe('keep') // kept across providers
    await prefs.activate(99) // unknown: nothing happens
    expect(prefs.activeSubscription.value).toBe(1)
    await prefs.removeSubscription(1) // the one in use stays
    expect(prefs.subscriptions.value.length).toBe(2)
    await prefs.removeSubscription(0)
    expect(prefs.subscriptions.value.length).toBe(1)
    expect(await prefs.logout()).toBeNull()
    expect(prefs.source.value.isConfigured).toBe(false)
    expect(prefs.subscriptions.value).toEqual([])
    expect(prefs.profile.value).toBeNull()
  })

  it('logout hands over to the next subscription, and keeps language, previews and who is watching', async () => {
    const { prefs } = make()
    await prefs.saveSource(src('a'))
    await prefs.addSubscription(src('b'))
    await prefs.saveProfile(2)
    await prefs.setPreviews(false, false)
    expect(await prefs.logout()).toBe(1)
    expect(prefs.source.value).toEqual(src('b'))
    expect(prefs.activeSubscription.value).toBe(1)
    expect(prefs.profile.value).toBe(2)
    expect(prefs.previews.value).toEqual([false, false])
  })

  it('an install from before the language setting stays Dutch after logging out, a new one takes the TV language', async () => {
    const s = new MemoryStorage()
    s.setItem('boschtv.host', 'http://a.example')
    s.setItem('boschtv.user', 'u')
    s.setItem('boschtv.pass', 'p')
    const old = new Prefs(s)
    await old.logout()
    expect(old.content.value.home).toBe(Language.DUTCH)
    expect(s.getItem('boschtv.home_language')).toBe('DUTCH')
    const fresh = make()
    await fresh.prefs.saveSource(src('a'))
    expect(fresh.storage.getItem('boschtv.home_language')).toBe(Language.ofDevice().name)
  })
})
