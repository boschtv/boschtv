// Kotlin has no test for what Library does with the database; these are new. A real UserDatabase and
// AppDatabase (in memory), a fake catalog and a fake Profiles.
import 'fake-indexeddb/auto'
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { IDBFactory } from 'fake-indexeddb'
import { Genre, Service } from '../core/Taxonomy'
import { Clock } from '../kit/clock'
import { MutableStateFlow } from '../kit/flow'
import { Texts } from '../ui/Texts'
import { AppDatabase } from './db/AppDatabase'
import { ChannelEntity, EpisodeEntity, KIND_MOVIE, KIND_SERIES, TitleCore } from './db/Entities'
import { SUGGESTED, UserDatabase } from './db/UserDatabase'
import { Card, type Catalog } from './Catalog'
import { Library, mayHaveMore } from './Library'
import type { Profiles } from './Profiles'

beforeAll(() => {
  Texts.init('en')
})

const DAY = 86_400_000

let n = 500
async function setup(episodes: EpisodeEntity[] = [], cards: Card[] = []) {
  ;(globalThis as { indexedDB: IDBFactory }).indexedDB = new IDBFactory()
  const user = await UserDatabase.create()
  const app = await AppDatabase.create(n++, { saveDelayMs: 0 })
  const profile = new MutableStateFlow<{ id: number } | null>({ id: 1 })
  const profiles = { id: async () => profile.value!.id, ids: async () => [1, 2], active: profile } as unknown as Profiles
  const catalog = {
    episodes: async (key: string) => episodes.filter((e) => e.titleKey === key),
    byKeys: async (keys: readonly string[]) => new Map(cards.filter((c) => keys.indexOf(c.key) >= 0).map((c) => [c.key, c] as [string, Card])),
    title: async (key: string) => ({ key, addedTs: 0, detailAt: 0 }),
    detail: async () => ({}),
    refreshWhatsNew: async () => {},
    genreShares: async () => new Array<number>(Genre.entries.length).fill(1 / Genre.entries.length),
  } as unknown as Catalog
  return { lib: new Library(user, app.channels(), catalog, profiles), user, app, profile }
}

const ep = (season: number, number: number, key = 's:t1', durationSecs = 2400) =>
  EpisodeEntity({ id: `${key}-${season}-${number}`, titleKey: key, season, number, name: `Name ${number}`, container: 'mkv', durationSecs, image: null, plot: null })

const card = (key: string, kind: number, genres: number, year: number | null = 2020, services = 0) =>
  new Card(key, kind, key, year, null, null, 7, genres, services, 0, 0, 1_700_000_000, null, null, null, null, null, null, null)

const title = (key: string, durationSecs = 6000) =>
  ({ ...TitleCore({ key, kind: 0, sourceId: 1, name: key, search: key, year: 2000, poster: null, container: 'mkv', addedTs: 1, rating: 5, lang: 0, pGenres: 0, services: 0, flags: 0, topRank: 0, alts: null, pPlot: null, pBackdrop: null, gen: 1 }), durationSecs }) as never

describe('What was watched, for the stats', () => {
  const MINUTE = 60_000
  const start = Date.UTC(2027, 0, 5, 20)
  const at = (minutes: number) => vi.spyOn(Clock, 'now').mockReturnValue(start + minutes * MINUTE)
  afterEach(() => vi.restoreAllMocks())
  const rows = async (lib: Library) => (await lib.watchedSince(0)).map((w) => [w.titleKey, w.start - start / MINUTE, w.ms / MINUTE, w.done])

  it('makes one line of an evening, also with a break in it, and another one the next day', async () => {
    const { lib } = await setup()
    for (const m of [5, 10, 15]) { at(m); await lib.played('s:t1', 5 * MINUTE) }
    at(75); await lib.played('s:t1', 5 * MINUTE)
    at(24 * 60); await lib.played('s:t1', 5 * MINUTE)
    expect(await rows(lib)).toEqual([['s:t1', 0, 20, 0], ['s:t1', 24 * 60 - 5, 5, 0]])
  })

  it('leaves out what was only zapped past', async () => {
    const { lib } = await setup()
    at(1); await lib.playedLive('NPO 1', 30_000)
    at(2); await lib.playedLive('NPO 1', 2 * MINUTE)
    expect(await rows(lib)).toEqual([['l:NPO 1', 0, 2, 0]])
  })

  it('counts what was seen to its end once, and not what was marked as watched', async () => {
    const eps = [ep(1, 1), ep(1, 2)]
    const { lib } = await setup(eps)
    at(40)
    await lib.played('s:t1', 40 * MINUTE)
    await lib.saveEpisode(eps[0], 100_000, 2_400_000)
    await lib.saveEpisode(eps[0], 2_300_000, 2_400_000)
    await lib.saveEpisode(eps[0], 2_390_000, 2_400_000)
    expect(await rows(lib)).toEqual([['s:t1', 0, 40, 1]])
    await lib.clearHistory()
    expect(await rows(lib)).toEqual([])
  })
})

describe('Library progress', () => {
  it('does not save the first minute of something new, and keeps the length it knew', async () => {
    const eps = [ep(1, 1), ep(1, 2), ep(1, 3)]
    const { lib } = await setup(eps)
    await lib.saveEpisode(eps[0], 30_000, 2_400_000)
    expect(await lib.progressOf('s:t1')).toEqual([])
    const v = lib.version.value
    await lib.saveEpisode(eps[0], 120_000, 2_400_000)
    expect(lib.version.value).toBe(v + 1)
    // The player does not know the length yet: the one saved before stays.
    await lib.saveEpisode(eps[0], 300_000, 0)
    const p = (await lib.progressOf('s:t1'))[0]
    expect(p.positionMs).toBe(300_000)
    expect(p.durationMs).toBe(2_400_000)
    expect(p.label).toBe('S1 · E1 · Name 1')
    // Not even known before: the catalog's own length.
    await lib.saveEpisode(eps[1], 90_000, 0)
    expect((await lib.progress('e:s:t1:1:2'))!.durationMs).toBe(2_400_000)
  })

  it('finishes at 93 per cent and puts the next episode in Continue watching', async () => {
    const eps = [ep(1, 1), ep(1, 2), ep(1, 3)]
    const { lib } = await setup(eps)
    await lib.saveEpisode(eps[0], 100_000, 2_400_000)
    await lib.saveEpisode(eps[0], 2_300_000, 2_400_000)
    const done = (await lib.progress('e:s:t1:1:1'))!
    expect(done.finished).toBe(true)
    const next = (await lib.progress('e:s:t1:1:2'))!
    expect(next.finished).toBe(false)
    expect(next.positionMs).toBe(0)
    expect(await lib.nextEpisode('s:t1', 's:t1-1-3')).toBeNull()
    expect((await lib.nextEpisode('s:t1', 's:t1-1-1'))!.number).toBe(2)
  })

  it('counts a long episode as seen when under two minutes are left, a short one not', async () => {
    const long = ep(1, 1, 's:t1', 3000)
    const short = ep(1, 2, 's:t1', 500)
    const { lib } = await setup([long, short])
    await lib.saveEpisode(long, 2_900_000, 3_000_000)
    await lib.saveEpisode(short, 420_000, 500_000)
    expect((await lib.progress('e:s:t1:1:1'))!.finished).toBe(true)
    expect((await lib.progress('e:s:t1:1:2'))!.finished).toBe(false)
  })

  it('keeps an episode seen when it is watched again and left early', async () => {
    const eps = [ep(1, 1), ep(1, 2)]
    const { lib } = await setup(eps)
    await lib.saveEpisode(eps[0], 100_000, 2_400_000)
    await lib.saveEpisode(eps[0], 2_350_000, 2_400_000)
    await lib.saveEpisode(eps[0], 200_000, 2_400_000)
    const p = (await lib.progress('e:s:t1:1:1'))!
    expect(p.finished).toBe(true)
    expect(p.positionMs).toBe(2_350_000)
  })

  it('goes on with a seen episode that is watched again, and keeps every checkmark', async () => {
    const eps = [ep(1, 1), ep(1, 2), ep(1, 3), ep(1, 4)]
    const { lib } = await setup(eps, [card('s:t1', KIND_SERIES, Genre.DRAMA.bit)])
    for (const e of eps.slice(0, 3)) {
      await lib.saveEpisode(e, 100_000, 2_400_000)
      await lib.saveEpisode(e, 2_350_000, 2_400_000)
    }
    const now = async () => {
      await new Promise((r) => setTimeout(r, 2))
      return (await lib.rawContinue(9)).map((p) => [p.number, p.positionMs])
    }
    expect(await now()).toEqual([[4, 0]])
    // Episodes 2 and 3 went by unseen: back to 2.
    await lib.saveEpisode(eps[1], 400_000, 2_400_000)
    expect(await now()).toEqual([[2, 400_000]])
    expect(await lib.resumePoint('s:t1')).toEqual([eps[1], 400_000])
    await lib.saveEpisode(eps[1], 2_350_000, 2_400_000)
    expect(await now()).toEqual([[3, 0]])
    await lib.saveEpisode(eps[2], 70_000, 2_400_000)
    expect(await now()).toEqual([[3, 70_000]])
    await lib.saveEpisode(eps[2], 2_350_000, 2_400_000)
    expect(await now()).toEqual([[4, 0]])
    expect((await lib.progressOf('s:t1')).filter((p) => p.finished).map((p) => p.number).sort()).toEqual([1, 2, 3])
  })

  it('saves a film under its own name, with the backdrop it has', async () => {
    const { lib } = await setup()
    await lib.saveMovie(title('m:t9', 6000), 77, 'mkv', 600_000, 0)
    const p = (await lib.progress('m:m:t9'))!
    expect(p.durationMs).toBe(6_000_000)
    expect(p.streamId).toBe(77)
    expect(p.season).toBeNull()
  })

  it('counts the episodes left in a season, but not in a very short one', async () => {
    const { lib } = await setup([ep(1, 1), ep(1, 2), ep(1, 3), ep(1, 4), ep(2, 1), ep(2, 2)])
    expect(await lib.leftInSeason(ep(1, 1))).toBe(3)
    expect(await lib.leftInSeason(ep(1, 4))).toBe(0)
    expect(await lib.leftInSeason(ep(2, 1))).toBe(0)
  })

  it('resumes the episode in progress, else the one after the last finished', async () => {
    const eps = [ep(1, 1), ep(1, 2), ep(1, 3)]
    const { lib } = await setup(eps)
    expect(await lib.resumePoint('s:none')).toBeNull()
    expect((await lib.resumePoint('s:t1'))![0].number).toBe(1)
    await lib.saveEpisode(eps[0], 100_000, 2_400_000)
    await lib.saveEpisode(eps[0], 2_350_000, 2_400_000)
    // Episode 2 was queued, with nothing watched of it yet.
    expect(await lib.resumePoint('s:t1')).toEqual([eps[1], 0])
    await lib.saveEpisode(eps[1], 500_000, 2_400_000)
    expect(await lib.resumePoint('s:t1')).toEqual([eps[1], 500_000])
  })
})

describe('Library continue watching', () => {
  it('has one tile per title with its progress, and shows what is left', async () => {
    const eps = [ep(1, 1), ep(1, 2)]
    const { lib } = await setup(eps, [card('s:t1', KIND_SERIES, Genre.DRAMA.bit), card('m:t9', KIND_MOVIE, Genre.ACTION.bit)])
    await lib.saveMovie(title('m:t9', 6000), 77, 'mkv', 1_500_000, 6_000_000)
    await lib.saveEpisode(eps[0], 600_000, 2_400_000)
    await lib.saveEpisode(eps[1], 0, 2_400_000).catch(() => {})
    const tiles = await lib.continueWatching()
    expect(tiles.map((c) => c.key).sort()).toEqual(['m:t9', 's:t1'])
    const film = tiles.find((c) => c.key === 'm:t9')!
    expect(film.progress).toBe(0.25)
    expect(film.label).toBe('1 h 15 min left')
    const series = tiles.find((c) => c.key === 's:t1')!
    expect(series.label).toBe('S1 · E1 · Name 1')
    expect(series.progress).toBe(0.25)
  })

  it('takes a title out of the row without forgetting it, and brings it back when watched again', async () => {
    const eps = [ep(1, 1)]
    const { lib } = await setup(eps, [card('s:t1', KIND_SERIES, Genre.DRAMA.bit)])
    await lib.saveEpisode(eps[0], 600_000, 2_400_000)
    expect((await lib.continueWatching()).length).toBe(1)
    await lib.removeFromContinue('s:t1')
    expect(await lib.continueWatching()).toEqual([])
    expect((await lib.rawContinue(10)).length).toBe(0)
    expect((await lib.progressOf('s:t1')).length).toBe(1)
    await new Promise((r) => setTimeout(r, 5))
    await lib.saveEpisode(eps[0], 700_000, 2_400_000)
    expect((await lib.continueWatching()).length).toBe(1)
    await lib.clearHistory()
    expect(await lib.progressOf('s:t1')).toEqual([])
  })
})

describe('Library after an old episode was opened again', () => {
  const eps = [ep(1, 1), ep(1, 2), ep(1, 3), ep(2, 1), ep(2, 2)]
  const wait = () => new Promise((r) => setTimeout(r, 3))
  /** Everything up to S2 E2 seen, then S1 E2 opened for a few minutes (it had no checkmark). */
  async function strayed() {
    const all = eps.slice()
    const made = await setup(all, [card('s:t1', KIND_SERIES, 0)])
    await made.lib.saveEpisode(eps[4], 2_390_000, 2_400_000)
    await wait()
    await made.lib.saveEpisode(eps[1], 200_000, 2_400_000)
    await wait()
    return { ...made, all }
  }

  it('opens a series seen to its end at the last episode, until a new one is in', async () => {
    const { lib, all } = await strayed()
    expect((await lib.seenAllOf('s:t1'))!.id).toBe(all[all.length - 1]!.id)
    expect(await lib.seenAllOf('s:none')).toBeNull()
    all.push(ep(2, 3))
    expect(await lib.seenAllOf('s:t1')).toBeNull()
  })

  it('leaves the series out of Continue watching, and brings a new episode in', async () => {
    const { lib, all } = await strayed()
    expect(await lib.rawContinue(10)).toEqual([])
    all.push(ep(2, 3))
    await lib.refreshNextUp()
    expect((await lib.rawContinue(10)).map((p) => p.contentId)).toEqual(['e:s:t1:2:3'])
    expect((await lib.resumePoint('s:t1'))![0].id).toBe('s:t1-2-3')
  })

  it('also when the series was removed from Continue watching', async () => {
    const { lib, all } = await strayed()
    await lib.removeFromContinue('s:t1')
    await wait()
    all.push(ep(2, 3))
    await lib.refreshNextUp()
    expect((await lib.continueWatching()).map((c) => c.key)).toEqual(['s:t1'])
  })

  it('sets checkmarks by hand', async () => {
    const { lib } = await setup(eps)
    await lib.saveEpisode(eps[0], 2_390_000, 2_400_000)
    await wait()
    // The furthest one moves the series on.
    await lib.markWatched(eps[1])
    expect((await lib.progress('e:s:t1:1:2'))!.finished).toBe(true)
    expect((await lib.rawContinue(10)).map((p) => p.contentId)).toEqual(['e:s:t1:1:3'])
    await wait()
    await lib.markWatched(eps[3])
    // An earlier one only gets its checkmark.
    await lib.markWatched(eps[2])
    expect((await lib.rawContinue(10)).map((p) => p.contentId)).toEqual(['e:s:t1:2:2'])
    // Two skipped by accident: back to the first of them.
    await lib.markNotWatched(eps[3])
    await lib.markNotWatched(eps[2])
    expect((await lib.rawContinue(10)).map((p) => p.contentId)).toEqual(['e:s:t1:1:3'])
    expect((await lib.resumePoint('s:t1'))!).toEqual([eps[2], 0])
  })

  it('keeps the checkmark when two saves come at once', async () => {
    const { lib } = await setup(eps)
    await lib.saveEpisode(eps[0], 100_000, 2_400_000)
    await Promise.all([lib.saveEpisode(eps[0], 2_390_000, 2_400_000), lib.saveEpisode(eps[0], 200_000, 2_400_000)])
    expect((await lib.progress('e:s:t1:1:1'))!.finished).toBe(true)
  })
})

describe('Library My List and thumbs', () => {
  it('toggles My List and lists the cards in the order they were added', async () => {
    const { lib } = await setup([], [card('m:t1', KIND_MOVIE, 0), card('m:t2', KIND_MOVIE, 0)])
    expect(await lib.inList('m:t1')).toBe(false)
    expect(await lib.toggleList('m:t1')).toBe(true)
    expect(await lib.toggleList('m:t2')).toBe(true)
    expect((await lib.myList()).map((c) => c.key).sort()).toEqual(['m:t1', 'm:t2'])
    expect(await lib.toggleList('m:t1')).toBe(false)
    expect((await lib.myList()).map((c) => c.key)).toEqual(['m:t2'])
  })

  it('rates up, down and back to nothing; a thumbs down hides the title from suggestions', async () => {
    const { lib } = await setup()
    expect(await lib.rating('m:t1')).toBeNull()
    await lib.rate('m:t1', true)
    expect(await lib.rating('m:t1')).toBe(true)
    await lib.rate('m:t1', false)
    expect(await lib.rating('m:t1')).toBe(false)
    expect(Array.from(await lib.hidden())).toEqual(['m:t1'])
    await lib.rate('m:t1', null)
    expect(await lib.rating('m:t1')).toBeNull()
    expect((await lib.hidden()).size).toBe(0)
  })

  it('keeps each profile apart', async () => {
    const { lib, profile } = await setup()
    await lib.rate('m:t1', true)
    profile.value = { id: 2 }
    expect(await lib.rating('m:t1')).toBeNull()
  })
})

describe('Library favourite channels', () => {
  const ch = (id: number, name: string, epg: string | null, sort: number) =>
    ({ id, name, search: name.toLowerCase(), logo: null, groupId: 'g', epgId: epg, num: sort, sort, archive: false, gen: 0 }) as ChannelEntity

  it('stars a channel with all its copies, and unstars them from any copy', async () => {
    const { lib, app } = await setup()
    const hd = ch(1, 'NPO 1', 'NPO1.nl', 0)
    const group2 = ch(2, 'NPO 1', 'NPO1.nl', 5)
    const other = ch(3, 'RTL 4', null, 1)
    await app.channels().insertChannels([hd, group2, other])
    await lib.toggleFavorite([hd, group2])
    expect((await lib.favoriteChannels()).map((c) => c.id)).toEqual([1])
    // Empty until it has looked, then right, and following every change.
    const stars = lib.favoriteChannelIds()
    expect(stars.value.size).toBe(0)
    const settle = () => new Promise((r) => setTimeout(r, 10))
    await settle()
    expect(Array.from(stars.value).sort()).toEqual([1, 2])
    await lib.toggleFavorite([group2])
    await settle()
    expect(stars.value.size).toBe(0)
    expect(await lib.favoriteChannels()).toEqual([])
    // One channel at a time.
    await lib.toggleFavorite(other)
    expect((await lib.favoriteChannels()).map((c) => c.id)).toEqual([3])
    await lib.toggleFavorite(other)
    expect(await lib.favoriteChannels()).toEqual([])
  })
})

describe('Library taste', () => {
  const cards = [
    card('s:t1', KIND_SERIES, Genre.CRIME.bit, 2019, Service.NETFLIX.bit),
    card('m:t2', KIND_MOVIE, Genre.COMEDY.bit, 2018),
    card('m:t3', KIND_MOVIE, Genre.HORROR.bit, 2015),
    card('m:t4', KIND_MOVIE, Genre.ACTION.bit, 2021),
  ]

  it('has nothing to say about a new profile', async () => {
    const { lib } = await setup([], cards)
    const t = await lib.taste()
    expect(t.hasHistory).toBe(false)
    expect(t.seeds).toEqual([])
    expect(t.kind).toBe(0)
    expect(t.era).toBeNull()
    expect(t.parts.every((p) => p === null)).toBe(true)
  })

  it('learns from what was finished and thumbed, and leaves out what was thumbed down', async () => {
    const eps = [1, 2, 3, 4].map((i) => ep(1, i))
    const { lib, user } = await setup(eps, cards)
    const now = Date.now()
    await lib.saveMovie(title('m:t2', 6000), 1, 'mkv', 100_000, 6_000_000)
    await lib.saveMovie(title('m:t2', 6000), 1, 'mkv', 5_900_000, 6_000_000)
    for (const e of eps) {
      await lib.saveEpisode(e, 100_000, 2_400_000)
      await lib.saveEpisode(e, 2_350_000, 2_400_000)
    }
    await lib.rate('m:t3', false)
    await lib.rate('m:t4', true)
    await lib.toggleList('m:t4')
    const t = await lib.taste()
    expect(t.hasHistory).toBe(true)
    expect(t.watched.has('s:t1')).toBe(true)
    expect(t.watched.has('m:t2')).toBe(true)
    expect(Array.from(t.disliked)).toEqual(['m:t3'])
    // What was just watched leads the seeds, the thumbs-up title follows; what was thumbed down is only a warning.
    expect(t.seeds.map((s) => s.card.key)).toEqual(['s:t1', 'm:t4', 'm:t2'])
    expect(t.seeds.find((s) => s.card.key === 'm:t4')!.liked).toBe(true)
    expect(t.seeds.find((s) => s.card.key === 's:t1')!.liked).toBe(false)
    expect(t.seeds.map((s) => s.card.key)).not.toContain('m:t3')
    expect(t.dropped.map((d) => d[0])).toEqual(['m:t3'])
    expect(t.dropped[0][1]).toBe(-1.5)
    expect(t.genre[Genre.ACTION.ordinal]).toBeGreaterThan(0)
    expect(t.genre[Genre.HORROR.ordinal]).toBeLessThan(0)
    expect(t.service[Service.NETFLIX.ordinal]).toBe(1)
    // Both films and series were liked, so with so little to go on it leans neither way far.
    expect(Math.abs(t.kind)).toBeLessThan(0.5)
    expect(t.era).toBeNull() // fewer than four titles with a year and a good score
    expect(user).toBeDefined()
    expect(Date.now() - now).toBeLessThan(10 * DAY)
  })

  it('offers a finished series again after a long while, when it was liked', async () => {
    const eps = [1, 2, 3, 4].map((i) => ep(1, i))
    const { lib, user } = await setup(eps, cards)
    for (const e of eps) {
      await lib.saveEpisode(e, 100_000, 2_400_000)
      await lib.saveEpisode(e, 2_350_000, 2_400_000)
    }
    expect((await lib.taste()).again).toEqual([])
    // Four months later.
    const rows = await user.library().progressOf(1, 's:t1')
    for (const r of rows) await user.library().saveProgress({ ...r, updatedAt: Date.now() - 130 * DAY })
    await lib.rate('s:t1', true)
    expect((await lib.taste()).again).toEqual(['s:t1'])
  })
})

describe('Ready for more than one TV', () => {
  const gone = async (user: UserDatabase) => (await user.library().removed(1)).map((r) => [r.kind, r.what])

  it('remembers what was taken away, until it is added again', async () => {
    const { lib, user, app } = await setup()
    const npo = ChannelEntity({ id: 1, name: 'NPO 1', search: 'npo 1', logo: null, groupId: 'g', epgId: null, num: 1, sort: 1, archive: false, gen: 0 })
    await app.channels().insertChannels([npo])
    await lib.toggleList('m:t1')
    await lib.rate('m:t1', true)
    await lib.toggleFavorite([npo])
    expect(await gone(user)).toEqual([])
    await lib.toggleList('m:t1')
    await lib.rate('m:t1', null)
    await lib.toggleFavorite(npo)
    expect(await gone(user)).toEqual([['list', 'm:t1'], ['rating', 'm:t1'], ['favorite', 'npo 1']])
    await lib.toggleList('m:t1')
    await lib.rate('m:t1', false)
    await lib.toggleFavorite(npo)
    expect(await gone(user)).toEqual([])
    await lib.clearHistory()
    expect(await gone(user)).toEqual([['history', '']])
  })

  it('keeps when something was done apart from the time shown', async () => {
    const eps = [ep(1, 1), ep(1, 2), ep(1, 3)]
    const { lib, user } = await setup(eps)
    await lib.saveEpisode(eps[1], 2_300_000, 2_400_000)
    // The next one was only put ready: nobody did that.
    const ready = (await lib.progress('e:s:t1:1:3'))!
    expect(ready.changedAt).toBe(SUGGESTED)
    expect(ready.updatedAt).toBeGreaterThan(SUGGESTED)
    await lib.saveEpisode(eps[2], 700_000, 2_400_000)
    expect((await lib.progress('e:s:t1:1:3'))!.changedAt).toBeGreaterThan(SUGGESTED)

    const long = Date.now() - 9 * DAY
    for (const r of await lib.progressOf('s:t1')) await user.library().saveProgress({ ...r, updatedAt: long, changedAt: long })
    await lib.markWatched(eps[0])
    const ticked = (await lib.progress('e:s:t1:1:1'))!
    expect(ticked.updatedAt).toBe(long)
    expect(ticked.changedAt).toBeGreaterThan(long)
    expect(ticked.markedAt).toBe(ticked.changedAt)
    await lib.markNotWatched(eps[1])
    const undone = (await lib.progress('e:s:t1:1:2'))!
    expect(undone.updatedAt).toBe(long)
    expect(undone.changedAt).toBeGreaterThan(long)
    expect(undone.markedAt).toBe(undone.changedAt)
  })
})

describe('A series ticked off without playing it', () => {
  const wait = () => new Promise((r) => setTimeout(r, 3))
  const two = () => [ep(1, 1), ep(1, 2), ep(1, 3), ep(2, 1), ep(2, 2)]
  const make = (eps: EpisodeEntity[]) => setup(eps, [card('s:t1', KIND_SERIES, Genre.DRAMA.bit)])
  const done = async (lib: Library) => (await lib.progressOf('s:t1')).filter((p) => p.finished).map((p) => p.season + ':' + p.number).sort()

  it('is no longer suggested, and comes back when a new season is in', async () => {
    const eps = two()
    const { lib } = await make(eps)
    const s = (await lib.watchedSeasons('s:t1'))!
    expect(s.seasons).toEqual([1, 2])
    await s.set(null, true)
    expect(await done(lib)).toEqual(['1:1', '1:2', '1:3', '2:1', '2:2'])
    expect((await lib.taste()).watched.has('s:t1')).toBe(true)
    expect((await lib.hidden()).has('s:t1')).toBe(true)
    expect(await lib.continueWatching()).toEqual([])
    await lib.refreshNextUp()
    expect(await lib.continueWatching()).toEqual([])
    eps.push(ep(3, 1))
    await lib.refreshNextUp()
    expect((await lib.rawContinue(10)).map((p) => p.contentId)).toEqual(['e:s:t1:3:1'])
  })

  it('goes on at the season after the ones ticked off', async () => {
    const { lib } = await make(two())
    const s = (await lib.watchedSeasons('s:t1'))!
    await s.set(1, true)
    expect(s.seen(1, await lib.progressOf('s:t1'))).toBe(3)
    expect(s.seen(2, await lib.progressOf('s:t1'))).toBe(0)
    expect((await lib.rawContinue(10)).map((p) => p.contentId)).toEqual(['e:s:t1:2:1'])
  })

  it('leaves nothing behind when it was a mistake', async () => {
    const { lib } = await make(two())
    const s = (await lib.watchedSeasons('s:t1'))!
    await s.set(null, true)
    await wait()
    await s.set(null, false)
    expect(await lib.progressOf('s:t1')).toEqual([])
    expect((await lib.taste()).watched.has('s:t1')).toBe(false)
    expect((await lib.hidden()).has('s:t1')).toBe(false)
    await lib.refreshNextUp()
    expect(await lib.continueWatching()).toEqual([])
  })

  it('gives a half-watched episode its place back', async () => {
    const eps = two()
    const { lib } = await make(eps)
    await lib.saveEpisode(eps[0], 2_390_000, 2_400_000)
    await wait()
    await lib.saveEpisode(eps[1], 900_000, 2_400_000)
    const s = (await lib.watchedSeasons('s:t1'))!
    await s.set(null, true)
    await wait()
    await s.set(null, false)
    expect(await done(lib)).toEqual(['1:1'])
    expect(await lib.resumePoint('s:t1')).toEqual([eps[1], 900_000])
  })

  it('takes off one season and keeps the other', async () => {
    const { lib } = await make(two())
    const s = (await lib.watchedSeasons('s:t1'))!
    await s.set(1, true)
    await wait()
    await s.set(2, true)
    await wait()
    await s.set(2, false)
    expect(await done(lib)).toEqual(['1:1', '1:2', '1:3'])
    expect((await lib.rawContinue(10)).map((p) => p.contentId)).toEqual(['e:s:t1:2:1'])
  })

  it('takes off what was seen before this was opened', async () => {
    const eps = two()
    const { lib } = await make(eps)
    await lib.markWatched(eps)
    await wait()
    const s = (await lib.watchedSeasons('s:t1'))!
    await s.set(null, false)
    expect(await done(lib)).toEqual([])
    expect((await lib.hidden()).has('s:t1')).toBe(false)
  })

  it('asks again for a show from long ago when something came in', () => {
    const asked = 1000 * DAY
    expect(mayHaveMore((asked + DAY) / 1000, asked, asked + 2 * DAY)).toBe(true)
    expect(mayHaveMore((asked - DAY) / 1000, asked, asked + 30 * DAY)).toBe(false)
    expect(mayHaveMore(0, asked, asked + 3 * DAY)).toBe(false)
    expect(mayHaveMore(0, asked, asked + 8 * DAY)).toBe(true)
  })
})
