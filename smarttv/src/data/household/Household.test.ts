// The real sync server in Cloudflare's own engine, with several made-up TVs. Needs `npm ci` in sync/; without it
// (somebody who only works on the TV app) these are skipped.
import 'fake-indexeddb/auto'
import { existsSync } from 'node:fs'
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { IDBFactory } from 'fake-indexeddb'
import { Clock } from '../../kit/clock'
import { Http } from '../../kit/http'
import { MutableStateFlow } from '../../kit/flow'
import { Scope } from '../../kit/scope'
import { Texts } from '../../ui/Texts'
import { Titles } from '../../core/Text'
import { AppDatabase } from '../db/AppDatabase'
import { EpisodeEntity } from '../db/Entities'
import { ContentIds, ProfileEntity, UserDatabase } from '../db/UserDatabase'
import type { Catalog } from '../Catalog'
import { Library } from '../Library'
import { Profiles } from '../Profiles'
import type { Prefs } from '../Prefs'
import type { Idb } from '../../kit/idb'
import type { KnownTitle } from './Homes'
import type { Known } from './Reconciler'
import { Household, type Login } from './Household'
import { HouseholdApi } from './HouseholdApi'
import { Room, type Given } from './Room'
import { HouseholdSetup } from './Setup'
import { DevicesWindows } from './Windows'

const SYNC = process.cwd().replace(/smarttv$/, 'sync')
const helper = SYNC + '/test/server.ts'
const there = existsSync(SYNC + '/node_modules')
const PROVIDER: Login = { host: 'http://tv.example:8080', username: 'floris', password: 'one' }
const APP = 'app-key-for-tests'

interface Server { mf: { ready: Promise<URL> }; raw(name: string, init: RequestInit): Promise<Response>; stop(): Promise<void> }
let server: Server
/** What the "internet" does with a call; tests change it. */
let line: (name: string) => 'up' | 'down' = () => 'up'
const calls: string[] = []

let n = 7000
const scopes: Scope[] = []
const households: Household[] = []

const title = (key: string, name: string, year: number | null = 2010): KnownTitle => ({ key, name, search: Titles.fold(name), year })

async function tv(name: string, catalog: KnownTitle[] = [], logins: Login[] = [PROVIDER], kept?: IDBFactory) {
  const disk = kept ?? new IDBFactory()
  ;(globalThis as { indexedDB: IDBFactory }).indexedDB = disk
  const scope = new Scope()
  scopes.push(scope)
  const user = await UserDatabase.create()
  const app = await AppDatabase.create(n++, { saveDelayMs: 0 })
  const titles = new Map(catalog.map((t) => [t.key, t]))
  const profile = new MutableStateFlow<number>(1)
  const profiles = new Profiles(user, { profile, saveProfile: async (id: number) => { profile.value = id } } as unknown as Prefs, scope)
  await profiles.id()
  const eps = (key: string) => [1, 2, 3, 4].map((i) =>
    EpisodeEntity({ id: `${key}-1-${i}`, titleKey: key, season: 1, number: i, name: `Name ${i}`, container: 'mkv', durationSecs: 2400, image: null, plot: null }))
  const lib = new Library(user, app.channels(), {
    title: async (key: string) => (titles.has(key) ? { key, addedTs: 0, detailAt: 0 } : null),
    episodes: async (key: string) => (titles.has(key) ? eps(key) : []), detail: async (key: string) => (titles.has(key) ? {} : null), byKeys: async () => new Map(),
  } as unknown as Catalog, profiles)
  const h = await Household.open(new HouseholdApi(new Http({ transport: 'fetch' }), 'https://sync.test', APP), scope, {
    user, titles: { get: (k) => titles.get(k), all: () => Array.from(titles.values()) },
    deviceName: () => name, logins: () => logins, isUntouched: (p) => p.name === 'Me' || p.name === ProfileDefault,
    onChanged: () => lib.changed(), onSeries: (s) => lib.watchedElsewhere(s),
  })
  households.push(h)
  const film = (key: string) => ({ key, durationSecs: 6000 }) as never
  return {
    name, scope, user, lib, profiles, h, disk, titles, logins,
    ep: (key: string, i: number) => eps(key)[i - 1]!,
    watch: (key: string, minutes: number) => lib.saveMovie(film(key), 1, 'mkv', minutes * 60_000, 6_000_000),
    minutes: async (key: string) => ((await lib.progress(ContentIds.movie(key)))?.positionMs ?? 0) / 60_000,
    names: () => user.profileTable.values().map((p) => p.name).sort(),
    restart: async () => { await h.flush(); await user.flush(); scope.cancel(); return tv(name, catalog, logins, disk) },
  }
}
type Tv = Awaited<ReturnType<typeof tv>>
let ProfileDefault = ''

/** Switches a TV off. It would look at the server some seconds later, in the middle of another test. */
function off(h: Household): void {
  const inside = h as unknown as { timer: ReturnType<typeof setTimeout> | null; soon: () => void }
  inside.soon = () => undefined
  if (inside.timer !== null) clearTimeout(inside.timer)
}

async function until<T>(get: () => T | null | undefined | false, what = 'it'): Promise<T> {
  for (let i = 0; i < 400; i++) {
    const v = get()
    if (v) return v
    await new Promise((r) => setTimeout(r, 25))
  }
  throw new Error(`${what} did not happen`)
}

/** Who came first is known by when they were made: two in one millisecond would be either of them. */
const later = () => new Promise((r) => setTimeout(r, 3))

let logins = 0
const provider = (): Login => ({ ...PROVIDER, username: 'u' + logins++ })

async function letIn(fresh: Tv, login: Login): Promise<void> {
  expect(await fresh.h.join(login)).toBe('done')
}

/** Two TVs of one household. */
async function pair(catalogA: KnownTitle[] = [], catalogB = catalogA) {
  const login = provider()
  const a = await tv('Living room', catalogA, [login])
  await a.profiles.save({ ...a.profiles.all.value[0]!, name: 'Floris' })
  expect(await a.h.create(login)).toBe('done')
  const b = await tv('Bedroom', catalogB, [login])
  await letIn(b, login)
  return { a, b, login }
}

describe.skipIf(!there)('the household', () => {
  beforeAll(async () => {
    Texts.init('en')
    const { t } = await import('../../ui/Texts')
    ProfileDefault = t('profile_default')
    const { startServer } = (await import(/* @vite-ignore */ helper)) as { startServer(n: number, vars: object): Promise<Server> }
    server = await startServer(3, { APP_KEYS: APP })
    const real = globalThis.fetch
    globalThis.fetch = (async (url: RequestInfo | URL, init?: RequestInit) => {
      if (!String(url).startsWith('https://sync.test/')) return real(url, init)
      const call = String(url).replace(/.*\/v1\//, '')
      calls.push(call)
      if (line(call) === 'down') throw new TypeError('Failed to fetch')
      return server.raw(call, init!)
    }) as typeof fetch
  }, 60_000)
  afterAll(() => server?.stop())
  afterEach(() => {
    line = () => 'up'
    Clock.reset()
    scopes.splice(0).forEach((s) => s.cancel())
    households.splice(0).forEach(off)
  })

  it('shows the profiles in the same order everywhere, the last one chosen', async () => {
    const login = provider()
    const a = await tv('Living room', [], [login])
    await a.profiles.save({ ...a.profiles.all.value[0]!, name: 'Floris' })
    await later()
    await a.profiles.save(ProfileEntity({ name: 'Kid', avatar: 'x', color: 2 }))
    await later()
    await a.profiles.save(ProfileEntity({ name: 'Guest', avatar: 'x', color: 3 }))
    await a.h.create(login)
    const b = await tv('Bedroom', [], [login])
    await letIn(b, login)
    const order = (x: typeof a) => x.profiles.all.value.map((p) => p.name)
    const move = (x: typeof a, name: string, place: number) => x.profiles.move(x.profiles.all.value.find((p) => p.name === name)!.id, place)
    await move(b, 'Guest', 1)
    await b.h.sync()
    await a.h.sync()
    expect([order(a), order(b)]).toEqual([['Guest', 'Floris', 'Kid'], ['Guest', 'Floris', 'Kid']])
    // A new name on one and a new order on the other: both stay.
    await a.profiles.save({ ...a.profiles.all.value[0]!, name: 'Visitor' })
    await move(b, 'Kid', 1)
    for (const x of [b, a, b]) await x.h.sync()
    expect([order(a), order(b)]).toEqual([['Kid', 'Visitor', 'Floris'], ['Kid', 'Visitor', 'Floris']])
  })

  it('lets a second TV in, which takes over the profiles instead of adding its own empty one', async () => {
    const login = provider()
    const a = await tv('Living room', [], [login])
    await a.profiles.save({ ...a.profiles.all.value[0]!, name: 'Floris' })
    await later()
    await a.profiles.save(ProfileEntity({ name: 'Kid', avatar: 'x', color: 2, kids: true }))
    await a.watch('m:t1', 20)
    expect(await a.h.isUsed(login)).toBe(false)
    expect(await a.h.create(login)).toBe('done')
    expect(await a.h.isUsed(login)).toBe(true)

    const b = await tv('Bedroom', [], [login])
    expect(await b.h.create(login)).toBe('used')
    await letIn(b, login)
    expect(b.names()).toEqual(['Floris', 'Kid'])
    expect(b.user.profileTable.values().find((p) => p.name === 'Kid')!.kids).toBe(true)
    expect(await b.minutes('m:t1')).toBe(20)
    await a.h.sync()
    expect(a.names()).toEqual(['Floris', 'Kid'])
    const d = await a.h.details()
    expect(d.devices.map((x) => [x.name, x.me])).toEqual([['Living room', true], ['Bedroom', false]])
    expect(d.logins.map((l) => l.label)).toEqual(['tv.example:8080'])
  })

  /** A TV somebody used already, let into the household of Floris and Kid: it has to ask who that was. */
  async function met() {
    const login = provider()
    const a = await tv('A', [], [login])
    await a.profiles.save({ ...a.profiles.all.value[0]!, name: 'Floris' })
    await later()
    await a.profiles.save(ProfileEntity({ name: 'Kid', avatar: 'x', color: 2, kids: true }))
    await a.watch('m:t1', 20)
    await a.watch('m:t2', 50)
    await a.lib.toggleList('m:t7')
    await a.h.create(login)
    await a.h.sync()
    const b = await tv('B', [], [login])
    await b.profiles.save({ ...b.profiles.all.value[0]!, name: 'floris' })
    await new Promise((r) => setTimeout(r, 5))
    await b.watch('m:t5', 30)
    await b.lib.toggleList('m:t6')
    await b.watch('m:t2', 5)
    // Taken away here, but not on the other TV.
    await b.lib.toggleList('m:t7')
    await b.lib.toggleList('m:t7')
    b.user.removedTable.set({ profileId: b.user.profileTable.values()[0]!.id, kind: 'history', what: '', at: 1 } as never)
    await letIn(b, login)
    return { a, b }
  }

  it('makes one of the same person on both TVs, called what the household calls them', async () => {
    const { a, b } = await met()
    const who = b.h.unsure.value!
    expect(who.name).toBe('floris')
    expect(who.others.map((it) => it.name)).toEqual(['Floris', 'Kid'])
    // Nothing is shared or changed before the answer.
    await b.h.sync()
    await a.h.sync()
    expect(a.names()).toEqual(['Floris', 'Kid'])
    expect(b.names()).toEqual(['floris'])
    expect(await a.minutes('m:t5')).toBe(0)

    await b.h.answer(who, who.others[0]!.profile)
    expect(b.h.unsure.value).toBe(null)
    await a.h.sync()
    for (const x of [a, b]) {
      expect(x.names()).toEqual(['Floris', 'Kid'])
      expect([await x.minutes('m:t1'), await x.minutes('m:t2'), await x.minutes('m:t5')]).toEqual([20, 50, 30])
      expect(await x.lib.inList('m:t6')).toBe(true)
      expect(await x.lib.inList('m:t7')).toBe(true)
    }
  })

  it('keeps the own profile of somebody else', async () => {
    const { a, b } = await met()
    await b.h.answer(b.h.unsure.value!, null)
    expect(b.h.unsure.value).toBe(null)
    await a.h.sync()
    expect(a.names()).toEqual(['Floris', 'Kid', 'floris'])
    expect(b.names()).toEqual(a.names())
    expect(await a.minutes('m:t5')).toBe(0)
    expect(await b.minutes('m:t5')).toBe(30)
  })

  it('asks who is who for everybody, and again after a restart', async () => {
    const login = provider()
    const a = await tv('A', [], [login])
    await a.profiles.save({ ...a.profiles.all.value[0]!, name: 'Floris' })
    await later()
    await a.profiles.save(ProfileEntity({ name: 'Kid', avatar: 'x', color: 2 }))
    await a.h.create(login)
    await a.h.sync()
    const old = await tv('B', [], [login])
    await old.profiles.save({ ...old.profiles.all.value[0]!, name: 'Kid' })
    await later()
    await old.profiles.save(ProfileEntity({ name: 'Guest', avatar: 'x', color: 3 }))
    await letIn(old, login)
    // The same name is the first answer.
    expect(old.h.unsure.value!.others.map((it) => it.name)).toEqual(['Kid', 'Floris'])
    await old.h.answer(old.h.unsure.value!, old.h.unsure.value!.others[0]!.profile)
    expect(old.h.unsure.value).toMatchObject({ name: 'Guest', others: [{ name: 'Floris' }] })
    const b = await old.restart()
    await b.h.sync()
    const setup = new HouseholdSetup(b.h, login, b.scope, true)
    setup.begin()
    const asked = () => (setup.view.value.at === 'who' ? setup.view.value.who : null)
    const first = await until(asked, 'the first question')
    expect(first.name).toBe('Kid')
    setup.answer(first.others[0]!.profile)
    const second = await until(() => (asked() !== first ? asked() : null), 'the second question')
    expect(second.name).toBe('Guest')
    // Answered without internet: passed on later.
    line = () => 'down'
    setup.answer(null)
    await until(() => setup.view.value.at === 'done')
    line = () => 'up'
    await b.h.sync()
    await a.h.sync()
    expect(b.h.unsure.value).toBe(null)
    expect(a.names()).toEqual(['Floris', 'Guest', 'Kid'])
    expect(b.names()).toEqual(a.names())
  })

  it('does not ask a TV that comes back, and keeps what it deleted meanwhile on the others', async () => {
    const { a, b, login } = await pair()
    await later()
    await a.profiles.save(ProfileEntity({ name: 'Kid', avatar: 'x', color: 2 }))
    await a.h.sync()
    await b.h.sync()
    await b.h.stop()
    await b.profiles.delete(b.user.profileTable.values().find((p) => p.name === 'Kid')!.id)
    expect(b.names()).toEqual(['Floris'])
    await letIn(b, login)
    expect(b.h.unsure.value).toBe(null)
    await a.h.sync()
    expect(a.names()).toEqual(['Floris', 'Kid'])
    expect(b.names()).toEqual(a.names())
  })

  it('opens a window by itself: once to share, and for who is who', async () => {
    const login = provider()
    const saved = { a: false, b: false }
    const a = await tv('A', [], [login])
    await a.profiles.save({ ...a.profiles.all.value[0]!, name: 'Floris' })
    const b = await tv('B', [], [login])
    await b.watch('m:t5', 30)
    const of = (x: Tv, name: 'a' | 'b') => new DevicesWindows(x.h, x.scope, () => login, async () => saved[name], async () => { saved[name] = true })
    const step = (w: DevicesWindows) => w.window.value?.setup ?? null
    const wa = of(a, 'a')
    wa.start()
    const first = await until(() => step(wa), 'the question')
    expect(first.view.value.at).toBe('first')
    first.yes()
    await until(() => a.h.on && wa.window.value === null && saved.a, 'sharing')

    const wb = of(b, 'b')
    wb.start()
    const used = await until(() => step(wb), 'the other question')
    expect(used.view.value.at).toBe('used')
    used.yes()
    await until(() => used.view.value.at === 'who', 'who is who')
    expect(wa.window.value).toBe(null)
    expect(step(wb)).toBe(used)
    wb.close()
    await until(() => wb.window.value === null && saved.b)
    // Not again by itself, but the next time.
    await b.h.sync()
    expect(wb.window.value).toBe(null)
    const b2 = await b.restart()
    const wb2 = of(b2, 'b')
    wb2.start()
    await b2.h.sync()
    const again = await until(() => step(wb2), 'the question again')
    expect(again.view.value.at).toBe('who')
    // Answered in Settings meanwhile: the window goes too.
    await b2.h.answer(b2.h.unsure.value!, null)
    await until(() => wb2.window.value === null)
  })

  it('goes on where the other TV was, and the last one to watch wins', async () => {
    const { a, b } = await pair()
    await a.watch('m:t1', 10)
    await a.h.sync()
    await b.h.sync()
    expect(await b.minutes('m:t1')).toBe(10)
    await b.watch('m:t1', 40)
    await b.h.sync()
    await a.h.sync()
    expect(await a.minutes('m:t1')).toBe(40)
    // Back to the start on purpose: that is the last thing somebody did.
    await a.watch('m:t1', 2)
    await a.h.sync()
    await b.h.sync()
    expect(await b.minutes('m:t1')).toBe(2)
  })

  it('leaves an episode finished that was only partly watched on the other device', async () => {
    const { a, b } = await pair([title('s:t9', 'some series')])
    const state = async (x: Tv, i: number) => { const p = await x.lib.progress(ContentIds.of(x.ep('s:t9', i))); return p && [p.positionMs / 60_000, p.finished] }
    // The phone begins without knowing that the TV has seen it to the end.
    await a.lib.saveEpisode(a.ep('s:t9', 1), 2_390_000, 2_400_000)
    await b.lib.saveEpisode(b.ep('s:t9', 1), 5 * 60_000, 2_400_000)
    await a.h.sync(); await b.h.sync(); await a.h.sync()
    for (const x of [a, b]) expect(await state(x, 1)).toEqual([5, true])
    // Taken off on purpose: everywhere, also while the other one goes on watching.
    await a.lib.markNotWatched(a.ep('s:t9', 1))
    await b.lib.saveEpisode(b.ep('s:t9', 1), 9 * 60_000, 2_400_000)
    await b.h.sync(); await a.h.sync(); await b.h.sync()
    for (const x of [a, b]) expect(await state(x, 1)).toEqual([9, false])
    calls.length = 0
    await a.h.sync(); await b.h.sync(); await a.h.sync()
    expect(calls.filter((c) => c === 'push')).toEqual([])
  })

  it('merges what both did while they could not reach each other', async () => {
    const { a, b } = await pair()
    line = () => 'down'
    await a.watch('m:t1', 10)
    await a.lib.toggleList('m:t2')
    await a.lib.rate('m:t3', true)
    // Not in the same millisecond: then either could be the last.
    await new Promise((r) => setTimeout(r, 5))
    await b.watch('m:t4', 20)
    await b.watch('m:t1', 30)
    await a.h.sync()
    await b.h.sync()
    expect(a.h.state.value).toMatchObject({ on: true, problem: 'offline' })
    line = () => 'up'
    await a.h.sync()
    await b.h.sync()
    await a.h.sync()
    for (const x of [a, b]) {
      expect(await x.minutes('m:t1')).toBe(30)
      expect(await x.minutes('m:t4')).toBe(20)
      expect(await x.lib.inList('m:t2')).toBe(true)
      expect(await x.lib.rating('m:t3')).toBe(true)
      expect(x.h.state.value).toMatchObject({ on: true, problem: null })
    }
  })

  it('costs nobody their place when the server is gone, also after a restart', async () => {
    const { a, b } = await pair()
    await a.watch('m:t1', 10)
    await a.h.sync()
    line = () => 'down'
    await a.watch('m:t1', 50)
    await a.h.sync()
    expect(await a.minutes('m:t1')).toBe(50)
    const again = await a.restart()
    expect(again.h.on).toBe(true)
    expect(await again.minutes('m:t1')).toBe(50)
    await again.h.sync()
    expect(await again.minutes('m:t1')).toBe(50)
    line = () => 'up'
    await again.h.sync()
    await b.h.sync()
    expect(await b.minutes('m:t1')).toBe(50)
  })

  it('takes away what was taken away elsewhere, and does not bring it back', async () => {
    const { a, b } = await pair()
    await a.lib.toggleList('m:t1')
    await a.lib.rate('m:t1', false)
    await a.h.sync()
    await b.h.sync()
    expect(await b.lib.inList('m:t1')).toBe(true)
    await b.lib.toggleList('m:t1')
    await b.lib.rate('m:t1', null)
    await b.h.sync()
    await a.h.sync()
    await b.h.sync()
    for (const x of [a, b]) {
      expect(await x.lib.inList('m:t1')).toBe(false)
      expect(await x.lib.rating('m:t1')).toBeNull()
    }
  })

  it('clears the watch history everywhere, but not what was watched since', async () => {
    const { a, b } = await pair()
    for (const k of ['m:t1', 'm:t2']) await a.watch(k, 10)
    await a.h.sync()
    await b.h.sync()
    await b.lib.clearHistory()
    await new Promise((r) => setTimeout(r, 5))
    await a.watch('m:t2', 25)
    await b.h.sync()
    await a.h.sync()
    await b.h.sync()
    for (const x of [a, b]) {
      expect(await x.minutes('m:t1')).toBe(0)
      expect(await x.minutes('m:t2')).toBe(25)
    }
  })

  it('adds up what was watched on both TVs for the stats, until the history is cleared', async () => {
    const { a, b } = await pair()
    const minute = 60_000
    const seen = async (x: Tv) => (await x.lib.watchedSince(0)).map((w) => [w.titleKey, Math.floor(w.ms / minute), w.done])
    await a.lib.played('m:t1', 42 * minute)
    await a.lib.playedLive('NPO 1', 30 * minute)
    await a.lib.playedLive('Zapped past', 20_000)
    await b.lib.played('s:t2', 12 * minute)
    for (const x of [a, b, a]) await x.h.sync()
    for (const x of [a, b]) expect((await seen(x)).sort()).toEqual([['l:NPO 1', 30, 0], ['m:t1', 42, 0], ['s:t2', 12, 0]])
    // Going on with it on one TV only makes that line longer.
    await a.lib.played('m:t1', 5 * minute)
    for (const x of [a, b]) await x.h.sync()
    for (const x of [a, b]) expect(await seen(x)).toContainEqual(['m:t1', 47, 0])
    const sent = calls.length
    for (const x of [a, b]) await x.h.sync()
    expect(calls.slice(sent)).not.toContain('push')
    await b.lib.clearHistory()
    for (const x of [b, a, b]) await x.h.sync()
    for (const x of [a, b]) expect(await seen(x)).toEqual([])
  })

  it('reads again what an older version of the app had to leave alone', async () => {
    const { a, b } = await pair()
    await a.lib.played('m:t1', 42 * 60_000)
    await a.h.sync()
    await b.h.sync()
    // As an app of before the stats kept it.
    await b.user.watched().clear(b.user.profileTable.values()[0]!.id)
    await b.h.flush()
    const kept = (b.h as unknown as { idb: Idb }).idb
    const me = (await kept.get<{ reads?: number }>('meta', 'me'))!
    delete me.reads
    const items = (await kept.getAll<Known>('items')).filter((it) => it.item?.kind === 'watched')
    expect(items.length).toBe(1)
    await kept.batch([{ op: 'put', store: 'meta', values: [me] }, { op: 'put', store: 'items', values: items.map((it) => ({ ...it, item: null, newer: true })) }])
    const again = await b.restart()
    await again.h.sync()
    expect((await again.lib.watchedSince(0)).map((w) => w.titleKey)).toEqual(['m:t1'])
  })

  it('removes a profile everywhere, and never the last one', async () => {
    const { a, b } = await pair()
    const kid = await a.profiles.save(ProfileEntity({ name: 'Kid', avatar: 'x', color: 2 }))
    await a.h.sync()
    await b.h.sync()
    expect(b.names()).toEqual(['Floris', 'Kid'])
    await a.profiles.delete(kid)
    const floris = b.user.profileTable.values().find((p) => p.name === 'Floris')!
    await b.profiles.delete(floris.id)
    await a.h.sync()
    await b.h.sync()
    await a.h.sync()
    await b.h.sync()
    expect(a.names().length).toBe(1)
    expect(b.names()).toEqual(a.names())
  })

  it('finds the same film at a provider with other numbers', async () => {
    const { a, b } = await pair([title('m:t27205', 'Inception')], [title('m:n:inception:2010', 'Inception')])
    await a.watch('m:t27205', 45)
    await a.h.sync()
    await b.h.sync()
    expect(await b.minutes('m:n:inception:2010')).toBe(45)
    expect(await b.minutes('m:t27205')).toBe(0)
    await b.watch('m:n:inception:2010', 60)
    await b.h.sync()
    await a.h.sync()
    expect(await a.minutes('m:t27205')).toBe(60)
    // And it stays quiet after that.
    calls.length = 0
    await a.h.sync()
    await b.h.sync()
    await a.h.sync()
    expect(calls.filter((c) => c === 'push')).toEqual([])
  })

  it('puts the next episode ready after one was finished on the other TV', async () => {
    const { a, b } = await pair([title('s:t9', 'Some series')])
    await a.lib.saveEpisode(a.ep('s:t9', 1), 100_000, 2_400_000)
    await a.lib.saveEpisode(a.ep('s:t9', 1), 2_350_000, 2_400_000)
    await a.h.sync()
    await b.h.sync()
    const row = (i: number) => b.user.progressTable.values().find((p) => p.titleKey === 's:t9' && p.number === i)
    await until(() => row(2), 'the next episode')
    expect(row(1)!.finished).toBe(true)
    expect(row(1)!.label).toBe('S1 · E1 · Name 1')
    expect(row(2)!.label).toBe('S1 · E2 · Name 2')
  })

  it('shares favourite channels', async () => {
    const { a, b } = await pair()
    const pid = await a.profiles.id()
    a.user.favoriteTable.replace({ profileId: pid, channel: 'npo 1', epgId: 'npo1.nl', addedAt: Clock.now() })
    await a.h.sync()
    await b.h.sync()
    expect(b.user.favoriteTable.values().map((f) => [f.channel, f.epgId])).toEqual([['npo 1', 'npo1.nl']])
    const f = b.user.favoriteTable.values()[0]!
    b.user.removedTable.replace({ profileId: f.profileId, kind: 'favorite', what: 'npo 1', at: Clock.after(f.addedAt) })
    b.user.favoriteTable.remove(b.user.favoriteTable.keyOf(f))
    await b.h.sync()
    await a.h.sync()
    expect(a.user.favoriteTable.size).toBe(0)
  })

  it('sends a history of a thousand films in parts, once', async () => {
    const login = provider()
    const a = await tv('A', [], [login])
    for (let i = 0; i < 1000; i++) await a.watch('m:t' + i, 5)
    calls.length = 0
    await a.h.create(login)
    expect(calls.filter((c) => c === 'push').length).toBe(11)
    const b = await tv('B', [], [login])
    await letIn(b, login)
    expect(b.user.progressTable.size).toBe(1000)
    calls.length = 0
    await a.watch('m:t3', 9)
    await a.h.sync()
    expect(calls.filter((c) => c === 'push').length).toBe(1)
  }, 30_000)

  it('comes in with the recovery code, and only with the newest', async () => {
    const { a } = await pair()
    await a.watch('m:t1', 33)
    await a.h.sync()
    const old = await a.h.newRecoveryCode()
    const code = await a.h.newRecoveryCode()
    const c = await tv('Kitchen')
    expect(await c.h.recover(old)).toBe('unknown')
    expect(await c.h.recover(code.toLowerCase().replace(/-/g, ' '))).toBe('done')
    expect(await c.minutes('m:t1')).toBe(33)
    expect((await c.h.details()).devices.map((d) => d.name)).toContain('Kitchen')
  })

  it('comes in with the recovery code when it has another subscription, and links that', async () => {
    const { a } = await pair()
    const other = provider()
    const c = await tv('Phone', [], [other])
    expect(await c.h.join(other)).toBe('unknown')
    expect(await c.h.recover(await a.h.newRecoveryCode())).toBe('done')
    expect(await c.h.link(other)).toBe('done')
    await letIn(await tv('Tablet', [], [other]), other)
    expect((await a.h.details()).devices).toHaveLength(4)
  })

  it('comes in by itself after an older app only once that one is updated', async () => {
    const login = provider()
    const a = await tv('A', [], [login])
    const inside = a.h as unknown as { api: HouseholdApi; me: { linked: Array<{ open?: boolean }> } }
    // As 2.43 did it: without the key others come in with.
    const create = inside.api.create
    vi.spyOn(inside.api, 'create').mockImplementationOnce(({ wrapped: _, ...b }) => create(b))
    expect(await a.h.create(login)).toBe('done')
    delete inside.me.linked[0]!.open
    const b = await tv('B', [], [login])
    const setup = new HouseholdSetup(b.h, login, b.scope, false)
    setup.begin()
    await until(() => setup.view.value.at === 'used')
    setup.yes()
    expect(await until(() => (setup.view.value.at === 'failed' ? setup.view.value.why : null))).toBe('old')
    expect(b.h.on).toBe(false)
    // Updated: one more call, once.
    calls.length = 0
    await a.h.sync()
    await a.h.sync()
    expect(calls.filter((c) => c === 'link')).toHaveLength(1)
    setup.again()
    await until(() => setup.view.value.at === 'used')
    setup.yes()
    await until(() => setup.view.value.at === 'done')
    expect(b.h.on).toBe(true)
  })

  it('says so when there are too many devices', async () => {
    const { a, login } = await pair()
    const api = (a.h as unknown as { api: HouseholdApi }).api
    const code = await a.h.codeOf(login)
    for (let i = 2; i < 20; i++) await api.enter({ login: code, secret: Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString('base64url') })
    const c = await tv('One too many', [], [login])
    expect(await c.h.join(login)).toBe('many')
    expect(await c.h.recover(await a.h.newRecoveryCode())).toBe('many')
    expect(c.h.on).toBe(false)
  })

  it('goes on by itself when it was taken out, and keeps everything', async () => {
    const { a, b } = await pair()
    await a.watch('m:t1', 12)
    await a.h.sync()
    await b.h.sync()
    const gone = (await a.h.details()).devices.find((d) => !d.me)!
    await a.h.remove(gone.id)
    await b.h.sync()
    expect(b.h.state.value).toEqual({ on: false, removed: true })
    expect(await b.minutes('m:t1')).toBe(12)
    expect((await b.restart()).h.on).toBe(false)
  })

  it('stops, and the last one out leaves nothing behind', async () => {
    const { a, b, login } = await pair()
    line = () => 'down'
    await expect(b.h.stop()).rejects.toThrow()
    expect(b.h.on).toBe(true)
    line = () => 'up'
    await b.h.stop()
    expect(b.h.state.value).toEqual({ on: false, removed: false })
    expect(await a.h.isUsed(login)).toBe(true)
    await a.h.stop()
    expect(await a.h.isUsed(login)).toBe(false)
  })

  it('passes on the place a film was left at, shortly after it was left', async () => {
    const { a, b } = await pair()
    await a.watch('m:t1', 10)
    calls.length = 0
    await new Promise((r) => setTimeout(r, 300))
    expect(calls).toEqual([])
    a.h.rested()
    await a.watch('m:t1', 11)
    await until(() => calls.indexOf('push') >= 0, 'saving')
    await a.h.flush()
    await b.h.sync()
    expect(await b.minutes('m:t1')).toBe(11)
  })

  it('passes on a pause at once, but pausing again and again only once a minute', async () => {
    const { a, b } = await pair()
    calls.length = 0
    await a.watch('m:t1', 10)
    a.h.paused()
    await until(() => calls.indexOf('push') >= 0, 'saving')
    await a.h.flush()
    await b.h.sync()
    expect(await b.minutes('m:t1')).toBe(10)
    calls.length = 0
    for (const minute of [11, 12, 13]) {
      await a.watch('m:t1', minute)
      a.h.paused()
    }
    await new Promise((r) => setTimeout(r, 1500))
    expect(calls).toEqual([])
    // Not forgotten: it goes when the minute is over.
    const inside = a.h as unknown as { timerAt: number }
    const wait = inside.timerAt - performance.now()
    expect(wait).toBeGreaterThan(50_000)
    expect(wait).toBeLessThan(60_000)
  })

  it('fetches what others did when Home is looked at, with one request, and not when that was only just done', async () => {
    const { a, b } = await pair()
    await a.watch('m:t1', 10)
    await a.h.sync()
    await b.h.flush()
    calls.length = 0
    b.h.freshen()
    await new Promise((r) => setTimeout(r, 200))
    expect(calls).toEqual([])
    const inside = b.h as unknown as { fetchedAt: number }
    inside.fetchedAt -= 30_000
    b.h.freshen()
    b.h.freshen()
    await until(() => calls.length > 0, 'fetching')
    await b.h.flush()
    expect(calls).toEqual(['pull'])
    expect(await b.minutes('m:t1')).toBe(10)
  })

  it('finds its films when the catalog only comes after the profiles, as when logging in', async () => {
    const { a, login } = await pair([title('m:t27205', 'Inception')])
    await a.watch('m:t27205', 45)
    await a.h.sync()
    const c = await tv('New', [], [login])
    await letIn(c, login)
    c.titles.set('m:n:inception:2010', title('m:n:inception:2010', 'Inception'))
    c.h.catalogChanged()
    await c.h.sync()
    expect(await c.minutes('m:n:inception:2010')).toBe(45)
  })

  it('asks the right question when logging in', async () => {
    const login = provider()
    const a = await tv('A', [], [login])
    const b = await tv('B', [], [login])
    const at = (s: HouseholdSetup) => s.view.value.at
    const first = new HouseholdSetup(a.h, login, a.scope, false)
    first.begin()
    await until(() => at(first) === 'first')
    first.yes()
    await until(() => at(first) === 'done')
    expect(a.h.on).toBe(true)

    const second = new HouseholdSetup(b.h, login, b.scope, false)
    second.begin()
    await until(() => at(second) === 'used')
    // Another way in.
    second.useCode()
    second.enter('WRONG')
    await until(() => second.view.value.at === 'recovery' && second.view.value.problem === 'wrong')
    second.again()
    await until(() => at(second) === 'used')
    second.yes()
    await until(() => at(second) === 'done')
    expect(b.h.on).toBe(true)
    expect((await a.h.details()).devices.map((d) => d.name)).toEqual(['A', 'B'])

    // Already in: nothing to ask.
    const third = new HouseholdSetup(b.h, login, b.scope, false)
    third.begin()
    expect(at(third)).toBe('done')
  })

  it('never keeps anybody from logging in', async () => {
    line = () => 'down'
    const a = await tv('A')
    const quiet = new HouseholdSetup(a.h, PROVIDER, a.scope, false)
    quiet.begin()
    await until(() => quiet.view.value.at === 'done')
    const asked = new HouseholdSetup(a.h, PROVIDER, a.scope, true)
    asked.begin()
    await until(() => asked.view.value.at === 'failed')
    // A server that takes forever.
    const slow = { available: true, on: false, isUsed: () => new Promise(() => {}) } as unknown as Household
    const waiting = new HouseholdSetup(slow, PROVIDER, a.scope, false, 50)
    waiting.begin()
    await until(() => waiting.view.value.at === 'done')
    expect(a.h.on).toBe(false)
  })

  it('follows a new password', async () => {
    const { a, login } = await pair()
    a.logins[0] = { ...login, password: 'two' }
    await a.h.sync()
    expect(await a.h.isUsed({ ...login, password: 'two' })).toBe(true)
    expect(await a.h.isUsed(login)).toBe(false)
    await letIn(await tv('C', [], [{ ...login, password: 'two' }]), { ...login, password: 'two' })
  })

  describe('with one stream', () => {
    const rooms: Room[] = []
    afterEach(() => rooms.splice(0).forEach((r) => r.close()))

    async function roomOf(t: Tv, login = 'one', streams = 1, pingMs?: number) {
      const url = (await server.mf.ready).href.replace(/^http/, 'ws').replace(/\/$/, '')
      const sockets: WebSocket[] = []
      const room = new Room(t.h, {
        login: () => login, streams: () => streams, waitMs: 3_000, giveMs: 600, againMs: [100], pingMs,
        socket: (a) => {
          const ws = new WebSocket(a.replace('wss://sync.test', url))
          sockets.push(ws)
          return ws
        },
      })
      rooms.push(room)
      return { room, sockets }
    }
    const place: Given = { what: 'm:dune', who: 'someone', at: 1_234_567 }

    it('says who watches, has it stop, and gives the exact place', async () => {
      const { a, b } = await pair()
      const [tvRoom, phone] = [(await roomOf(a)).room, (await roomOf(b)).room]
      const by: string[] = []
      const seat = tvRoom.enter((name) => { by.push(name); seat.uses('nothing'); return place })
      seat.uses('watching')
      const mine = phone.enter(() => null)
      await until(() => phone.others.value.length === 1, 'hearing of the TV')
      const others = await phone.inTheWay()
      expect(others).toMatchObject([{ name: 'Living room', quiet: false }])
      expect(phone.taken).toBe(true)
      expect(await phone.take(others)).toEqual(place)
      expect(by).toEqual(['Bedroom'])
      expect(await phone.inTheWay()).toEqual([])
      // And back again.
      mine.uses('watching')
      await until(() => tvRoom.others.value.length === 1, 'hearing of the phone')
      expect(await tvRoom.inTheWay()).toMatchObject([{ name: 'Bedroom' }])
    })

    it('is not in the way with another subscription or with streams to spare', async () => {
      const { a, b } = await pair()
      const seat = (await roomOf(a)).room.enter(() => place)
      seat.uses('watching')
      const other = (await roomOf(b, 'two')).room
      other.enter(() => null)
      expect(await other.inTheWay()).toEqual([])
      const spare = (await roomOf(b, 'one', 2)).room
      spare.enter(() => null)
      expect(await spare.inTheWay()).toEqual([])
    })

    it('knows a silent picture from somebody who watches', async () => {
      const { a, b } = await pair()
      const seat = (await roomOf(a)).room.enter(() => { seat.uses('nothing'); return null })
      seat.uses('quietly')
      const phone = (await roomOf(b)).room
      phone.enter(() => null)
      const others = await until2(() => phone.inTheWay())
      expect(others).toMatchObject([{ quiet: true }])
      expect(phone.taken).toBe(false)
      expect(await phone.take(others)).toBeNull()
      expect(await phone.inTheWay()).toEqual([])
    })

    it('goes on without a device that does not answer', async () => {
      const { a, b } = await pair()
      const tvSide = await roomOf(a)
      const seat = tvSide.room.enter(() => place)
      seat.uses('watching')
      const phone = (await roomOf(b)).room
      phone.enter(() => null)
      const others = await until2(() => phone.inTheWay())
      tvSide.sockets.forEach((ws) => { ws.onmessage = null })
      expect(await phone.take(others)).toBeNull()
      expect(await phone.inTheWay()).toEqual([])
    })

    it('comes back by itself after the connection broke, and is quiet when the server is away', async () => {
      const { a, b } = await pair()
      const tvSide = await roomOf(a)
      const seat = tvSide.room.enter(() => place)
      seat.uses('watching')
      const phone = (await roomOf(b)).room
      phone.enter(() => null)
      await until2(() => phone.inTheWay())
      const broken = tvSide.sockets[0]!
      broken.close()
      broken.onclose!({} as CloseEvent) // The local server is slow to say so.
      await until(() => phone.others.value.length === 0, 'the TV gone')
      await until(() => phone.others.value.length === 1, 'the TV back')
      const third = (await roomOf(b)).room
      line = () => 'down'
      third.enter(() => null)
      expect(await third.inTheWay()).toEqual([])
    })

    it('notices a connection that went quiet', async () => {
      const { a, b } = await pair()
      const side = await roomOf(a, 'one', 1, 60)
      side.room.enter(() => null)
      const seat = (await roomOf(b)).room.enter(() => place)
      seat.uses('watching')
      await until(() => side.room.others.value.length === 1, 'hearing of the other')
      await new Promise((r) => setTimeout(r, 300))
      expect(side.sockets.length).toBe(1)
      side.sockets[0]!.send = () => {}
      await until(() => side.sockets.length === 2 && side.room.others.value.length === 1, 'a new connection')
    })

    it('connects to nothing without a player', async () => {
      const { a } = await pair()
      const before = calls.length
      const { room, sockets } = await roomOf(a)
      room.enter(() => null).leave()
      expect(sockets.length).toBe(0)
      expect(calls.slice(before).filter((c) => c === 'live').length).toBeLessThanOrEqual(1)
    })
  })
})

describe('a clock that is wrong', () => {
  afterEach(() => Clock.reset())
  it('is corrected by the server’s, a little difference is not', () => {
    Clock.heard(Date.now() + 5000)
    expect(Clock.offset).toBe(0)
    Clock.heard(Date.now() + 86_400_000)
    expect(Clock.offset).toBeGreaterThan(86_300_000)
    expect(Clock.after(Clock.now() + 1000)).toBeGreaterThan(Clock.now() + 900)
  })
  it('is believed again once the TV has set it right', () => {
    const real = Date.now
    const start = real()
    try {
      Date.now = () => 1000 + (real() - start)
      Clock.heard(start)
      expect(Math.abs(Clock.now() - start)).toBeLessThan(1000)
      Date.now = real
      expect(Clock.offset).toBe(0)
      expect(Math.abs(Clock.now() - real())).toBeLessThan(1000)
    } finally { Date.now = real }
  })
})

async function until2<T>(get: () => Promise<T[]>): Promise<T[]> {
  for (let i = 0; i < 100; i++) {
    const v = await get()
    if (v.length > 0) return v
    await new Promise((r) => setTimeout(r, 25))
  }
  throw new Error('nobody was heard of')
}
