import 'fake-indexeddb/auto'
import { describe, expect, it } from 'vitest'
import { IDBFactory } from 'fake-indexeddb'
import { EpisodeEntity } from './Entities'
import { openIdb } from '../../kit/idb'
import { ConstraintError, ContentIds, ProfileEntity, SUGGESTED, USER_STORES, UserDatabase, type ProgressEntity } from './UserDatabase'

const newFactory = () => {
  ;(globalThis as { indexedDB: IDBFactory }).indexedDB = new IDBFactory()
}

const episode = (id: string, season: number, number: number) =>
  EpisodeEntity({ id, titleKey: 's:t1399', season, number, name: 'x', container: 'mkv', durationSecs: 0, image: null, plot: null })

/** UserDataTest.kt: what people made themselves must not depend on the IPTV provider. */
describe('ContentIds', () => {
  it('sameEpisodeOnAnotherProviderHasTheSameId', () => {
    // Two providers, two ids of their own for season 1 episode 3.
    expect(ContentIds.of(episode('48213', 1, 3))).toBe(ContentIds.of(episode('990017', 1, 3)))
    expect(ContentIds.of(episode('48213', 1, 3))).toBe('e:s:t1399:1:3')
    expect(ContentIds.movie('m:t278')).toBe('m:m:t278')
  })

  it('placesRowsFromBeforeTheChange', () => {
    expect(ContentIds.fromLegacy('m:m:t278', 'm:t278', null, null, null)).toBe('m:m:t278')
    expect(ContentIds.fromLegacy('e:48213', 's:t1399', '48213', 2, 5)).toBe('e:s:t1399:2:5')
    expect(ContentIds.fromLegacy('e:48213', 's:t1399', '48213', null, 5)).toBeNull()
  })
})

const progress = (profileId: number, contentId: string, titleKey: string, updatedAt: number): ProgressEntity => ({
  profileId, contentId, titleKey, season: null, number: null, label: null, image: null, streamId: null, container: null,
  positionMs: 5, durationMs: 10, finished: false, updatedAt, changedAt: updatedAt, markedAt: 0,
})

describe('UserDatabase', () => {
  it('keeps what the versions of a channel turned out to be', async () => {
    newFactory()
    const live = (await UserDatabase.create()).live()
    await live.saveFact({ id: '0/zs2|Ziggo Sport 2 8K', lines: 1080, heard: '', spoken: null, updatedAt: 1 })
    await live.saveFact({ id: '0/zs2|Ziggo Sport 2 8K', lines: 1080, heard: '', spoken: 'en', updatedAt: 2 })
    expect((await live.facts()).map((it) => [it.id, it.lines, it.spoken])).toEqual([['0/zs2|Ziggo Sport 2 8K', 1080, 'en']])
  })

  it('keeps history per profile, newest first, and replaces a row of the same film', async () => {
    newFactory()
    const db = await UserDatabase.create()
    const lib = db.library()
    await lib.saveProgress(progress(1, 'm:a', 'a', 10))
    await lib.saveProgress(progress(1, 'm:b', 'b', 30))
    await lib.saveProgress(progress(2, 'm:c', 'c', 50))
    await lib.saveProgress({ ...progress(1, 'm:a', 'a', 20), positionMs: 9 })
    expect((await lib.recentProgress(1, 10)).map((p) => p.contentId)).toEqual(['m:b', 'm:a'])
    expect((await lib.recentProgress(1, 1)).length).toBe(1)
    expect((await lib.progress(1, 'm:a'))!.positionMs).toBe(9)
    expect(await lib.progress(2, 'm:a')).toBeNull()
    expect((await lib.progressOf(1, 'b')).length).toBe(1)
    await lib.clearProgress(1, 'a')
    expect((await lib.recentProgress(1, 10)).length).toBe(1)
    await lib.clearAllProgress(1)
    expect((await lib.recentProgress(2, 10)).length).toBe(1)
  })

  it('counts titles, not rows: a series ticked off as a whole does not push the others out', async () => {
    newFactory()
    const lib = (await UserDatabase.create()).library()
    await lib.saveProgress(progress(1, 'm:a', 'a', 10))
    await lib.saveAllProgress(Array.from({ length: 50 }, (_, i) => progress(1, 'e:s:' + i, 's', 20)))
    expect((await lib.recentProgress(1, 2)).length).toBe(51)
    expect((await lib.recentProgress(1, 1)).every((p) => p.titleKey === 's')).toBe(true)
  })

  it('knows what was begun: not what was only put ready', async () => {
    newFactory()
    const lib = (await UserDatabase.create()).library()
    await lib.saveProgress(progress(1, 'm:a', 'a', 10))
    await lib.saveProgress({ ...progress(1, 'e:s:1', 's', 20), finished: true })
    await lib.saveProgress({ ...progress(1, 'e:s:2', 's', 30), positionMs: 0 })
    await lib.saveProgress({ ...progress(1, 'e:x:1', 'x', 40), positionMs: 0 })
    expect(await lib.begun(1)).toEqual([{ titleKey: 's', lastAt: 30 }, { titleKey: 'a', lastAt: 10 }])
  })

  it('keeps My List, hidden, thumbs and favourites', async () => {
    newFactory()
    const db = await UserDatabase.create()
    const lib = db.library()
    await lib.addToList({ profileId: 1, titleKey: 'a', addedAt: 1 })
    await lib.addToList({ profileId: 1, titleKey: 'b', addedAt: 2 })
    expect(await lib.myList(1)).toEqual(['b', 'a'])
    expect(await lib.inList(1, 'a')).toBe(true)
    await lib.removeFromList(1, 'a')
    expect(await lib.inList(1, 'a')).toBe(false)
    await lib.rate({ profileId: 1, titleKey: 'a', liked: true, at: 1 })
    expect((await lib.rating(1, 'a'))!.liked).toBe(true)
    await lib.unrate(1, 'a')
    expect(await lib.ratings(1)).toEqual([])
    await lib.hide({ profileId: 1, titleKey: 'a', at: 5 })
    expect((await lib.hidden(1)).length).toBe(1)
    await lib.addFavorite({ profileId: 1, channel: 'rtl 4', epgId: null, addedAt: 20 })
    await lib.addFavorite({ profileId: 1, channel: 'npo 1 hd', epgId: 'NPO1.nl', addedAt: 10 })
    expect((await lib.favorites(1)).map((f) => f.channel)).toEqual(['npo 1 hd', 'rtl 4'])
    await lib.removeFavorite(1, 'rtl 4')
    expect((await lib.favorites(1)).length).toBe(1)
  })

  it('numbers profiles and never gives a number twice', async () => {
    newFactory()
    const db = await UserDatabase.create()
    const dao = db.profiles()
    expect(await dao.insert(ProfileEntity({ id: 1, name: 'Me', avatar: 'x', color: 0 }))).toBe(1)
    await expect(dao.insert(ProfileEntity({ id: 1, name: 'Again', avatar: 'x', color: 0 }))).rejects.toBeInstanceOf(ConstraintError)
    const two = await dao.insert(ProfileEntity({ name: 'Kid', avatar: 'y', color: 1, kids: true }))
    expect(two).toBe(2)
    await dao.delete(two)
    expect(await dao.insert(ProfileEntity({ name: 'Third', avatar: 'z', color: 2 }))).toBe(3)
    await dao.update({ ...(await dao.observe().value[0]), name: 'Renamed' })
    await dao.update(ProfileEntity({ id: 99, name: 'ghost', avatar: '', color: 0 }))
    expect(dao.observe().value.map((p) => p.name)).toEqual(['Renamed', 'Third'])
    expect(await dao.count()).toBe(2)
    expect(await dao.ids()).toEqual([1, 3])
  })

  it('tells observers once per tick, only the ones listening', async () => {
    newFactory()
    const db = await UserDatabase.create()
    const flow = db.library().observeFavorites(1)
    const heard: number[] = []
    const stop = flow.subscribe((l) => heard.push(l.length))
    // Three writes in the same tick.
    void db.library().addFavorite({ profileId: 1, channel: 'a', epgId: null, addedAt: 1 })
    void db.library().addFavorite({ profileId: 1, channel: 'b', epgId: null, addedAt: 2 })
    void db.library().addFavorite({ profileId: 2, channel: 'c', epgId: null, addedAt: 3 })
    await Promise.resolve()
    await new Promise((r) => setTimeout(r, 0))
    expect(heard).toEqual([2]) // one tell, with the answer after all three writes
    expect(flow.value.length).toBe(2)
    stop()
    await db.library().addFavorite({ profileId: 1, channel: 'd', epgId: null, addedAt: 4 })
    await new Promise((r) => setTimeout(r, 0))
    expect(heard).toEqual([2])
    expect(flow.value.length).toBe(3) // still right when read
  })

  it('survives a restart: updates, logout and provider switch never touch it', async () => {
    newFactory()
    const a = await UserDatabase.create()
    await a.profiles().insert(ProfileEntity({ id: 1, name: 'Me', avatar: 'x', color: 0 }))
    const kid = await a.profiles().insert(ProfileEntity({ name: 'Kid', avatar: 'k', color: 1, kids: true }))
    await a.library().saveProgress(progress(1, 'm:a', 'a', 1))
    await a.library().addToList({ profileId: 1, titleKey: 'a', addedAt: 1 })
    await a.live().saveSetting({ family: '0/npo1', aspect: 2, version: '4K', audio: null, subtitles: null, updatedAt: 1 })
    await a.live().remind({ profileId: 1, family: 'f', start: 50, title: 't', channelName: 'c' })
    await a.live().save({ profileId: 1, family: '', start: 0, title: 'Show', stop: 0, channelName: null, subtitle: null, description: null, image: null, savedAt: 1 })
    await a.live().saveWatch({ profileId: 1, family: 'f', channelName: 'c', title: null, start: 0, watchedMs: 5, updatedAt: 9 })
    await a.library().removeFromList(1, 'zzz')
    await a.profiles().delete(kid)
    await a.close()
    const b = await UserDatabase.create()
    expect(b.persistent).toBe(true)
    expect(await b.profiles().ids()).toEqual([1])
    expect((await b.library().progress(1, 'm:a'))!.positionMs).toBe(5)
    expect(await b.library().myList(1)).toEqual(['a'])
    expect((await b.live().setting('0/npo1'))!.aspect).toBe(2)
    expect((await b.live().allReminders()).length).toBe(1)
    expect((await b.live().saved(1)).length).toBe(1)
    expect((await b.live().watch(1, 'f', 0))!.watchedMs).toBe(5)
    // The deleted profile's number is not given again.
    expect(await b.profiles().insert(ProfileEntity({ name: 'New', avatar: 'n', color: 0 }))).toBe(kid + 1)
    await b.library().clearList(1)
    await b.close()
    expect(await (await UserDatabase.create()).library().myList(1)).toEqual([])
  })

  it('brings along what a TV from before version 2 kept, and fills in the new fields once', async () => {
    newFactory()
    const old = await openIdb({ name: UserDatabase.NAME, version: 1, stores: USER_STORES.filter((s) => s.name !== 'removed') })
    await old.put('profiles', { id: 1, name: 'Me', avatar: 'x', color: 0, createdAt: 100, kids: false })
    const { changedAt: _, markedAt: __, ...seen } = progress(1, 'm:a', 'a', 50)
    await old.putMany('progress', [seen, { ...seen, contentId: 'e:s:1:2', positionMs: 0 }, { ...seen, contentId: 'e:s:1:1', positionMs: 0, finished: true }])
    await old.put('my_list', { profileId: 1, titleKey: 'a', addedAt: 7 })
    old.close()

    const a = await UserDatabase.create()
    expect(a.persistent).toBe(true)
    const me = a.profiles().observe().value[0]
    expect([me.name, me.changedAt, me.place, me.placedAt]).toEqual(['Me', 100, 0, 0])
    expect(me.syncId).toMatch(/^[0-9a-f]{32}$/)
    expect(await a.library().progress(1, 'm:a')).toEqual({ ...seen, changedAt: 50, markedAt: 0 })
    expect((await a.library().progress(1, 'e:s:1:2'))!.changedAt).toBe(SUGGESTED)
    expect((await a.library().progress(1, 'e:s:1:2'))!.markedAt).toBe(0)
    expect((await a.library().progress(1, 'e:s:1:1'))!.changedAt).toBe(50)
    expect((await a.library().progress(1, 'e:s:1:1'))!.markedAt).toBe(50)
    expect(await a.library().myList(1)).toEqual(['a'])
    await a.library().noteRemoved({ profileId: 1, kind: 'list', what: 'b', at: 9 })
    await a.close()

    const b = await UserDatabase.create()
    expect(b.profiles().observe().value[0].syncId).toBe(me.syncId)
    expect(await b.library().removed(1)).toEqual([{ profileId: 1, kind: 'list', what: 'b', at: 9 }])
    await b.close()
  })

  it('prunes live data as the Kotlin queries do', async () => {
    newFactory()
    const db = await UserDatabase.create()
    const live = db.live()
    await live.remind({ profileId: 1, family: 'f', start: 10, title: 'a', channelName: 'c' })
    await live.remind({ profileId: 1, family: 'f', start: 90, title: 'b', channelName: 'c' })
    await live.pruneReminders(50)
    expect((await live.allReminders()).map((r) => r.title)).toEqual(['b'])
    const s = (start: number, stop: number, title: string, savedAt: number) => ({ profileId: 1, family: 'f', start, title, stop, channelName: null, subtitle: null, description: null, image: null, savedAt })
    await live.save(s(10, 20, 'old', 1))
    await live.save(s(0, 0, 'followed', 2))
    await live.save(s(100, 200, 'future', 3))
    await live.pruneSaved(50)
    expect((await live.saved(1)).map((x) => x.title)).toEqual(['future', 'followed'])
    await live.unsave(1, 'f', 0, 'followed')
    expect((await live.saved(1)).length).toBe(1)
    const h = (family: string, start: number, updatedAt: number) => ({ profileId: 1, family, channelName: 'c', title: null, start, watchedMs: 1, updatedAt })
    await live.saveWatch(h('a', 0, 10))
    await live.saveWatch(h('b', 0, 30))
    await live.saveWatch(h('b', 5, 20))
    expect((await live.recent(1, 2)).map((x) => x.updatedAt)).toEqual([30, 20])
    expect((await live.since(1, 15)).length).toBe(2)
    await live.forget(1, 'b')
    expect((await live.recent(1, 9)).length).toBe(1)
    await live.pruneHistory(50)
    expect((await live.recent(1, 9)).length).toBe(0)
  })

  it('works, in memory only, when IndexedDB is missing', async () => {
    const real = globalThis.indexedDB
    ;(globalThis as { indexedDB?: unknown }).indexedDB = undefined
    try {
      const errors: string[] = []
      const db = await UserDatabase.create({ onError: (_e, w) => errors.push(w) })
      expect(db.persistent).toBe(false)
      expect(db.persistenceProblem).toMatch(/does not exist/)
      await db.library().addToList({ profileId: 1, titleKey: 'a', addedAt: 1 })
      await db.flush()
      expect(await db.library().myList(1)).toEqual(['a'])
    } finally {
      globalThis.indexedDB = real
    }
  })
})
