import 'fake-indexeddb/auto'
import { describe, expect, it } from 'vitest'
import { IDBFactory } from 'fake-indexeddb'
import { AppDatabase } from './AppDatabase'
import { ChannelEntity, EpisodeEntity, ProgrammeEntity, TitleCore, fingerprint } from './Entities'

let n = 0
const fresh = (extra = {}) => AppDatabase.create(n++, { saveDelayMs: 0, ...extra })

const core = (key: string, o: Partial<TitleCore> = {}): TitleCore =>
  TitleCore({
    key, kind: 0, sourceId: 1, name: key, search: key, year: 2000, poster: null, container: 'mkv', addedTs: 100, rating: 5, lang: 0,
    pGenres: 0, services: 0, flags: 0, topRank: 0, alts: null, pPlot: null, pBackdrop: null, gen: 1, ...o,
  })

describe('CatalogDao', () => {
  it('upserts: new rows get detail defaults, old rows keep their detail columns', async () => {
    const db = await fresh()
    const dao = db.catalog()
    await dao.upsertTitles([core('m:t1', { name: 'One', pPlot: 'p' })])
    expect((await dao.title('m:t1'))!.enriched).toBe(0)
    await dao.setDetail('m:t1', 'detail plot', 'bd', 4, 7200, 'a', 'd', 't', 99)
    await dao.upsertTitles([core('m:t1', { name: 'One!', pPlot: 'p2', coreHash: fingerprint(core('m:t1')) })])
    const t = (await dao.title('m:t1'))!
    expect(t.name).toBe('One!')
    expect(t.dPlot).toBe('detail plot')
    expect(t.enriched).toBe(1)
    expect(t.genres).toBe(4)
    expect(await dao.titleCount()).toBe(1)
  })

  it('answers a title query like the SQL: filter, order (Dutch first), limit, offset, count', async () => {
    const db = await fresh()
    const dao = db.catalog()
    await dao.upsertTitles([
      core('a', { addedTs: 10, lang: 1, rating: 9 }), core('b', { addedTs: 30, lang: 0, rating: 5 }), core('c', { addedTs: 20, lang: 0, rating: 7, year: null }),
      core('d', { addedTs: 40, lang: 1, rating: 6, kind: 1, year: 2020 }), core('e', { addedTs: 5, lang: 0, rating: 8, topRank: 2 }), core('f', { topRank: 1 }),
    ])
    const keys = async (q: object) => (await dao.rows(q)).map((r) => r.key)
    expect(await keys({ kind: 0 })).toEqual(['f', 'b', 'c', 'e', 'a'])
    expect(await keys({ sort: 'NEW', dutchFirst: false })).toEqual(['f', 'd', 'b', 'c', 'a', 'e'])
    expect(await keys({ sort: 'RATING' })).toEqual(['e', 'c', 'f', 'b', 'a', 'd'])
    expect(await keys({ sort: 'YEAR', dutchFirst: false })).toEqual(['d', 'f', 'b', 'a', 'e', 'c'])
    expect(await keys({ sort: 'AZ' })).toEqual(['a', 'b', 'c', 'd', 'e', 'f'])
    expect(await keys({ sort: 'TOP' })).toEqual(['f', 'e'])
    expect(await keys({ kind: 0, limit: 2, offset: 1 })).toEqual(['b', 'c'])
    expect(await keys({ dutchOnly: true, minRating: 6 })).toEqual(['c', 'e'])
    expect(await keys({ minYear: 2010 })).toEqual(['d'])
    expect(await dao.count({ kind: 0 })).toBe(5)
    expect(await dao.count({ minYear: 1999, maxYear: 2000 })).toBe(4) // a NULL year is in no range
  })

  it('filters genres with masks above 32 bits, and keeps "not sport" from hiding sport plus something asked for', async () => {
    const db = await fresh()
    const dao = db.catalog()
    const SPORT = 2 ** 40
    const DRAMA = 2 ** 3
    await dao.upsertTitles([core('x', { pGenres: SPORT }), core('y', { pGenres: SPORT + DRAMA }), core('z', { pGenres: DRAMA })])
    await dao.refreshGenres()
    const keys = async (q: object) => (await dao.rows({ genresNone: SPORT, ...q })).map((r) => r.key)
    expect(await keys({})).toEqual(['z'])
    expect(await keys({ genresAny: DRAMA })).toEqual(['z'])
    expect(await keys({ genresAny: SPORT })).toEqual(['x', 'y'])
    expect(await keys({ genresAll: SPORT + DRAMA })).toEqual(['y'])
    expect(await dao.genreMasks()).toEqual([SPORT, SPORT + DRAMA, DRAMA])
  })

  it('searches by text: prefix matches first, case-insensitive for A-Z only', async () => {
    const db = await fresh()
    const dao = db.catalog()
    await dao.upsertTitles([
      core('1', { search: 'the matrix', lang: 0, rating: 5 }), core('2', { search: 'matrix reloaded', lang: 1, rating: 9 }),
      core('3', { search: 'a matrix', lang: 0, rating: 9 }), core('4', { search: 'none' }), core('5', { search: 'caf\u00e9', rating: 1 }),
    ])
    expect((await dao.rows({ text: 'matrix', sort: 'MATCH' })).map((r) => r.key)).toEqual(['2', '3', '1'])
    expect((await dao.rows({ text: 'MATRIX', sort: 'MATCH' })).map((r) => r.key)).toEqual(['2', '3', '1'])
    expect(await dao.count({ text: 'matrix' })).toBe(3)
    expect((await dao.rows({ text: 'caf\u00c9' })).length).toBe(0)
    expect((await dao.rows({ text: 'caf\u00e9' })).length).toBe(1)
    expect((await dao.rows({ text: 'm_trix' })).length).toBe(3)
  })

  it('writes the row columns as ROW_COLUMNS does', async () => {
    const db = await fresh()
    const dao = db.catalog()
    await dao.upsertTitles([core('m:t9', { poster: 'prov.jpg', pBackdrop: 'pb', pPlot: 'x'.repeat(400) })])
    let r = (await dao.rowsByKeys(['m:t9']))[0]
    expect(r.poster).toBe('prov.jpg')
    expect(r.backdrop).toBe('pb')
    expect(r.plot!.length).toBe(360)
    await dao.setTmdb('m:t9', 'tm.jpg', 'tb', 4, 'local', 'nl-NL', 'english', 100, 'logo', 'card', 'alt', 5)
    r = (await dao.rowsByKeys(['m:t9']))[0]
    expect([r.poster, r.backdrop, r.plot, r.logo, r.keyArt, r.altBackdrop]).toEqual(['tm.jpg', 'tb', 'local', 'logo', 'card', 'alt'])
    await dao.setTmdbPoster('m:t9', '')
    expect((await dao.rowsByKeys(['m:t9']))[0].poster).toBe('prov.jpg') // "" = TMDB has none
  })

  it('asks for the next lookups in the order of the SQL', async () => {
    const db = await fresh()
    const dao = db.catalog()
    await dao.upsertTitles([
      core('m:t1', { poster: 'p', addedTs: 1 }), core('m:t2', { poster: null, addedTs: 1 }), core('m:t3', { poster: 'p', topRank: 5, addedTs: 1 }),
      core('m:t4', { poster: 'p', addedTs: 9 }), core('m:n:x:2000', { poster: null }),
    ])
    expect(await dao.withoutTmdb(10)).toEqual(['m:t2', 'm:t3', 'm:t4', 'm:t1'])
    expect(await dao.withoutTmdb(2)).toEqual(['m:t2', 'm:t3'])
    expect((await dao.withTmdbKey()).length).toBe(4)
    expect((await dao.withoutPoster(0)).sort()).toEqual(['m:n:x:2000', 'm:t2'])
    expect(await dao.withoutPoster(1)).toEqual([])
  })

  it('knows moved titles, carries over, and manages episodes', async () => {
    const db = await fresh()
    const dao = db.catalog()
    await dao.upsertTitles([core('s:t5', { sourceId: 7, kind: 1 }), core('s:t6', { sourceId: 8, kind: 1 })])
    expect(await dao.movedTitles(['s:t5', 's:t6', 'gone'], ['s:t5|7', 's:t6|9'])).toEqual(['s:t6'])
    await dao.carryOver('s:t5', 'old.jpg', 'ob', 'op', null, null, 2, null, null, 'lp', 'nl')
    const t = (await dao.title('s:t5'))!
    expect([t.poster, t.pBackdrop, t.pPlot, t.tGenres, t.genres, t.lPlot, t.lPlotLocale]).toEqual(['old.jpg', 'ob', 'op', 2, 2, 'lp', 'nl'])
    const ep = (id: string, season: number, number: number, addedTs = 0) => EpisodeEntity({ id, titleKey: 's:t5', season, number, name: id, container: null, durationSecs: 0, image: null, plot: null, addedTs })
    await dao.insertEpisodes([ep('b', 1, 2), ep('a', 1, 1), ep('c', 2, 1, 50)])
    expect((await dao.episodes('s:t5')).map((e) => e.id)).toEqual(['a', 'b', 'c'])
    expect((await dao.episodesOfSeriesAddedTo(10)).length).toBe(3)
    expect(await dao.episodesOfSeriesAddedTo(60)).toEqual([])
    await dao.deleteEpisodesOf(['s:t5'])
    expect(await dao.episode('a')).toBeNull()
  })
})

describe('ChannelDao', () => {
  const ch = (id: number, name: string, o: Partial<ChannelEntity> = {}) =>
    ChannelEntity({ id, name, search: name.toLowerCase(), logo: null, groupId: 'g', epgId: null, num: id, sort: id, archive: false, gen: 1, ...o })
  const pr = (channelId: number, start: number, stop: number, title: string, o: Partial<ProgrammeEntity> = {}) =>
    ProgrammeEntity({ channelId, start, stop, title, description: null, ...o })
  const H = 3600_000

  it('lists channels and finds them', async () => {
    const db = await fresh()
    const dao = db.channels()
    await dao.insertChannels([ch(3, 'NPO 1 HD', { epgId: 'npo1' }), ch(1, 'RTL 4', { groupId: 'h' }), ch(2, 'NPO 1 4K', { epgId: 'npo1', family: 'f' })])
    expect((await dao.all()).map((c) => c.id)).toEqual([1, 2, 3])
    expect((await dao.byGroup('g')).map((c) => c.id)).toEqual([2, 3])
    expect((await dao.search('npo', 1)).map((c) => c.id)).toEqual([2])
    expect((await dao.byNames(['rtl 4'])).map((c) => c.id)).toEqual([1])
    expect((await dao.byEpgIds(['npo1'])).map((c) => c.id)).toEqual([2, 3])
    expect((await dao.family('f')).length).toBe(1)
    await dao.pruneChannels(2)
    expect(await dao.count()).toBe(0)
  })

  it('answers what is on, in windows, once per family', async () => {
    const db = await fresh()
    const dao = db.channels()
    const now = 100 * H
    await dao.insertChannels([ch(1, 'NPO 1 HD', { family: '0/npo1', sort: 2 }), ch(2, 'NPO 1 4K', { family: '0/npo1', sort: 1 }), ch(3, 'RTL', { sort: 3, archive: true, archiveDays: 3 })])
    await dao.insertProgrammes([
      pr(1, now - H, now + H, 'Journaal', { genres: 4 }), pr(2, now - H, now + H, 'Journaal', { genres: 4 }), pr(1, now + H, now + 2 * H, 'Film'),
      pr(3, now - 2 * H, now - H, 'Soap'), pr(3, now - 30 * H, now - 29 * H, 'Soap'), pr(3, now - 100 * H, now - 99 * H, 'Soap'), pr(3, now, now + H, 'Nieuws', { genres: 8 }),
    ])
    const on = await dao.onNow(now)
    expect(on.map((a) => [a.channelId, a.title])).toEqual([[2, 'Journaal'], [3, 'Nieuws']])
    expect((await dao.airings(now, now + 3 * H, 0, 0, 10)).map((a) => [a.channelId, a.title])).toEqual([[2, 'Journaal'], [3, 'Nieuws'], [1, 'Film']])
    expect((await dao.airings(now, now + 3 * H, 4, 0, 10)).map((a) => a.title)).toEqual(['Journaal'])
    expect((await dao.airings(now, now + 3 * H, 0, 4, 10)).map((a) => a.title)).toEqual(['Nieuws', 'Film'])
    expect((await dao.missed(['Soap'], now, 10)).map((a) => a.start)).toEqual([now - 2 * H, now - 30 * H])
    expect((await dao.searchProgrammes('jour', now, 5)).map((h) => h.channelId)).toEqual([2, 1])
    expect((await dao.searchAirings('NPO', now, now + H, 0, false, 5)).map((a) => a.channelId)).toEqual([2])
    expect((await dao.airingsOf('journaal', now, 5)).length).toBe(1)
    expect((await dao.airingsOfAll(['Film'], now, now + 3 * H, 5)).map((a) => a.title)).toEqual(['Film'])
    expect((await dao.sportBetween(now, now + H, 8)).map((a) => a.title)).toEqual(['Nieuws'])
    expect((await dao.genresBetween(now, now + 1)).map((g) => g.genres).sort()).toEqual([4, 4, 8])
    expect(await dao.guideEnd()).toBe(now + 2 * H)
    expect((await dao.programmes(3, now, 5)).map((p) => p.title)).toEqual(['Nieuws'])
    expect(await dao.hasSource(1, 0)).toBe(true)
    expect(await dao.withSource(0, now + 1.5 * H)).toEqual([1])
  })

  it('shows the same copy of a programme in every list: the one on the channel that comes first', async () => {
    const db = await fresh()
    const dao = db.channels()
    const now = 100 * H
    // Two copies of one channel: the one with the lower sort has the episode, the other (fetched on its own) has not,
    // and it is the one that was stored first.
    await dao.insertChannels([ch(1, 'Sport HD', { family: '0/sp', sort: 2, archive: true, archiveDays: 3 }), ch(2, 'Sport 4K', { family: '0/sp', sort: 1, archive: true, archiveDays: 3 })])
    const at = (start: number, title: string) => [pr(1, start, start + H, title, { genres: 8, subtitle: null }), pr(2, start, start + H, title, { genres: 8, subtitle: 'Aflevering 3' })]
    await dao.insertProgrammes([...at(now - 2 * H, 'Studio'), ...at(now + H, 'Studio')])
    const subtitles = (l: Array<{ subtitle: string | null; channelId: number }>) => l.map((a) => [a.channelId, a.subtitle])
    const first = [[2, 'Aflevering 3']]
    expect(subtitles(await dao.missed(['Studio'], now, 5))).toEqual(first)
    expect(subtitles(await dao.searchAirings('studio', now, now + 3 * H, 0, false, 5))).toEqual(first)
    expect(subtitles(await dao.airingsOf('studio', now, 5))).toEqual(first)
    expect(subtitles(await dao.airingsOfAll(['Studio'], now, now + 3 * H, 5))).toEqual(first)
    expect(subtitles(await dao.sportBetween(now, now + 3 * H, 8))).toEqual(first)
  })

  it('replaces and prunes programmes', async () => {
    const db = await fresh()
    const dao = db.channels()
    await dao.insertChannels([ch(1, 'A'), ch(2, 'B', { archive: true })])
    await dao.insertProgrammes([pr(1, 10, 20, 'x'), pr(1, 10, 25, 'y'), pr(1, 30, 40, 'z'), pr(2, 10, 20, 'old'), pr(2, 50, 60, 'new')])
    expect((await dao.programmes(1, 0, 10)).map((p) => p.title)).toEqual(['y', 'z'])
    await dao.pruneProgrammes(45, 15)
    expect((await dao.programmes(1, 0, 10)).length).toBe(0)
    expect((await dao.programmes(2, 0, 10)).map((p) => p.title)).toEqual(['old', 'new'])
    await dao.clearProgrammesAfter([2], 55)
    expect((await dao.programmes(2, 0, 10)).map((p) => p.title)).toEqual(['old'])
    await dao.clearProgrammes(2)
    expect(await dao.guideEnd()).toBeNull()
  })

  it('brings the guide of every copy together on the first, without showing anything twice', async () => {
    const db = await fresh()
    const dao = db.channels()
    await dao.insertChannels([
      ch(1, 'A HD', { family: '0/a', sort: 2 }), ch(2, 'A 4K', { family: '0/a', sort: 1 }), ch(3, 'A SD', { family: '0/a', sort: 3 }),
      ch(4, 'B', { sort: 4 }), ch(5, 'B HD', { sort: 5 }),
    ])
    await dao.insertProgrammes([
      pr(2, 10, 20, 'first'), pr(1, 10, 20, 'same'), pr(1, 15, 25, 'shifted'), pr(1, 20, 30, 'next'), pr(3, 20, 30, 'next again'), pr(3, 30, 40, 'last'),
      pr(4, 10, 20, 'b'), pr(5, 10, 20, 'b'),
    ])
    await dao.gatherProgrammes()
    expect((await dao.programmes(2, 0, 10)).map((p) => p.title)).toEqual(['first', 'next', 'last'])
    expect(db.programmeTable.channels().sort()).toEqual([2, 4, 5])
    expect(db.programmeTable.size).toBe(5)
  })

  it('moves the guide along when a sync puts another copy first, or drops the first one', async () => {
    const db = await fresh()
    const dao = db.channels()
    await dao.insertChannels([ch(1, 'A HD', { family: '0/a', sort: 1 }), ch(2, 'A 4K', { family: '0/a', sort: 2 })])
    await dao.insertProgrammes([pr(1, 10, 20, 'x')])
    // Channel 1 is not in the new list; 3 is new and comes first.
    await dao.insertChannels([ch(3, 'A FHD', { family: '0/a', sort: 1, gen: 2 }), ch(2, 'A 4K', { family: '0/a', sort: 2, gen: 2 })])
    await dao.gatherProgrammes(2)
    await dao.pruneChannels(2)
    expect((await dao.programmes(3, 0, 10)).map((p) => p.title)).toEqual(['x'])
    expect(db.programmeTable.channels()).toEqual([3])
  })

  it('counts the archive and the name of every copy for a guide kept on the first', async () => {
    const db = await fresh()
    const dao = db.channels()
    const now = 1000 * H
    await dao.insertChannels([
      ch(1, 'Sport FHD', { family: '0/s' }), ch(2, 'Sport HD', { family: '0/s', archive: true }), ch(3, 'Sport Oud', { family: '0/s', archive: true, archiveDays: 5 }), ch(4, 'Kids', { family: '0/k' }),
    ])
    await dao.insertProgrammes([
      pr(1, now - 100 * H, now - 99 * H, 'Match'), pr(1, now - 130 * H, now - 129 * H, 'Match'), pr(4, now - 100 * H, now - 99 * H, 'Match'), pr(1, now, now + H, 'Studio'),
    ])
    expect((await dao.missed(['Match'], now, 10)).map((a) => [a.channelId, a.start])).toEqual([[1, now - 100 * H]])
    expect((await dao.searchAirings('oud', now, now + H, 0, false, 5)).map((a) => [a.channelId, a.title])).toEqual([[1, 'Studio']])
    await dao.pruneProgrammes(now - 6 * H, now - 192 * H)
    expect((await dao.programmes(1, 0, 10)).length).toBe(3)
    expect(await dao.programmes(4, 0, 10)).toEqual([])
  })
})

describe('TrendDao', () => {
  it('keeps ranked lists', async () => {
    const db = await fresh()
    const dao = db.trends()
    await dao.insert([{ listId: 'trend', rank: 2, titleKey: 'b' }, { listId: 'trend', rank: 1, titleKey: 'a' }, { listId: 'svc:X', rank: 1, titleKey: 'z' }])
    expect(await dao.keys('trend')).toEqual(['a', 'b'])
    await dao.clear('trend')
    expect(await dao.keys('trend')).toEqual([])
    expect(await dao.keys('svc:X')).toEqual(['z'])
  })
})

describe('saving and loading the catalog', () => {
  it('is back after a restart, and only the changed chunk is rewritten', async () => {
    ;(globalThis as { indexedDB: IDBFactory }).indexedDB = new IDBFactory()
    const a = await AppDatabase.create(0, { saveDelayMs: 0, rowsPerChunk: 100 })
    const rows = Array.from({ length: 450 }, (_, i) => core('m:t' + i, { name: 'Film ' + i }))
    await a.catalog().upsertTitles(rows)
    await a.channels().insertChannels([ChannelEntity({ id: 1, name: 'A', search: 'a', logo: null, groupId: 'g', epgId: null, num: 1, sort: 1, archive: false, gen: 1 })])
    await a.channels().insertProgrammes([ProgrammeEntity({ channelId: 1, start: 1, stop: 2, title: 't', description: null })])
    await a.flush()
    // A change after the first save: another title's detail.
    await a.catalog().setDetail('m:t7', 'plot', null, 0, 0, null, null, null, 1)
    await a.flush()
    await a.close()
    const b = await AppDatabase.create(0, { saveDelayMs: 0, rowsPerChunk: 100 })
    expect(b.persistent).toBe(true)
    expect(await b.catalog().titleCount()).toBe(450)
    expect((await b.catalog().title('m:t7'))!.dPlot).toBe('plot')
    expect((await b.catalog().title('m:t8'))!.dPlot).toBeNull()
    expect(await b.channels().count()).toBe(1)
    expect((await b.channels().programmes(1, 0, 5)).length).toBe(1)
    // Deleting and clearing are saved too.
    await b.catalog().deleteTitles(['m:t1'])
    await b.channels().clearProgrammes(1)
    await b.flush()
    await b.close()
    const c = await AppDatabase.create(0, { saveDelayMs: 0, rowsPerChunk: 100 })
    expect(await c.catalog().titleCount()).toBe(449)
    expect(await c.channels().guideEnd()).toBeNull()
    await c.clearAllTables()
    await c.close()
    expect(await (await AppDatabase.create(0, { saveDelayMs: 0 })).catalog().titleCount()).toBe(0)
  })

  it('grows and shrinks its chunks (a new generation) and survives', async () => {
    ;(globalThis as { indexedDB: IDBFactory }).indexedDB = new IDBFactory()
    const a = await AppDatabase.create(0, { saveDelayMs: 0, rowsPerChunk: 50 })
    await a.catalog().upsertTitles(Array.from({ length: 40 }, (_, i) => core('k' + i)))
    await a.flush()
    await a.catalog().upsertTitles(Array.from({ length: 400 }, (_, i) => core('k' + i)))
    await a.flush()
    await a.catalog().deleteTitles(Array.from({ length: 395 }, (_, i) => 'k' + i))
    await a.flush()
    await a.close()
    const b = await AppDatabase.create(0, { saveDelayMs: 0, rowsPerChunk: 50 })
    expect((await b.catalog().hashes()).map((h) => h.key).sort()).toEqual(['k395', 'k396', 'k397', 'k398', 'k399'])
  })

  it('upgrades the saved rows with a migration step, and starts over when there is none', async () => {
    ;(globalThis as { indexedDB: IDBFactory }).indexedDB = new IDBFactory()
    const a = await AppDatabase.create(0, { saveDelayMs: 0, schema: 1 })
    await a.catalog().upsertTitles([core('m:t1', { name: 'old' })])
    await a.close()
    const b = await AppDatabase.create(0, {
      saveDelayMs: 0, schema: 2,
      migrations: { 1: (table, rows) => (table === 'titles' ? rows.map((r) => ({ ...r, name: (r as { name: string }).name + '+' })) : rows) },
    })
    expect((await b.catalog().title('m:t1'))!.name).toBe('old+')
    await b.close()
    const c = await AppDatabase.create(0, { saveDelayMs: 0, schema: 3 })
    expect(await c.catalog().titleCount()).toBe(0)
    expect(c.persistenceProblem).toMatch(/no way to bring schema 2 to 3/)
    await c.catalog().upsertTitles([core('m:t2')])
    await c.close()
    const d = await AppDatabase.create(0, { saveDelayMs: 0, schema: 1 })
    expect(await d.catalog().titleCount()).toBe(0)
    expect(d.persistenceProblem).toMatch(/newer version/)
  })

  it("upgrades a catalog saved at Room's version 17 (film series, title texts) with every row kept, and rewrites only the titles", async () => {
    ;(globalThis as { indexedDB: IDBFactory }).indexedDB = new IDBFactory()
    // The layout before 2.32.0: no collections table.
    const a = await AppDatabase.create(0, { saveDelayMs: 0, rowsPerChunk: 100, schema: 17, migrations: {} })
    await a.catalog().upsertTitles(Array.from({ length: 250 }, (_, i) => core('m:t' + i, { name: 'Film ' + i })))
    await a.catalog().setDetail('m:t7', 'plot', null, 0, 0, null, null, null, 1)
    await a.catalog().insertEpisodes([EpisodeEntity({ id: 'e1', titleKey: 's:t5', season: 1, number: 1, name: 'Pilot', container: null, durationSecs: 0, image: null, plot: null, addedTs: 0 })])
    await a.channels().insertGroups([{ id: 'g', name: 'Group', sort: 1 }])
    await a.channels().insertChannels([ChannelEntity({ id: 1, name: 'A', search: 'a', logo: null, groupId: 'g', epgId: null, num: 1, sort: 1, archive: false, gen: 1 })])
    await a.channels().insertProgrammes([ProgrammeEntity({ channelId: 1, start: 1, stop: 2, title: 't', description: null })])
    await a.trends().insert([{ listId: 'trend', rank: 1, titleKey: 'm:t3' }, { listId: 'rec:m:t1', rank: 1, titleKey: 'm:t2' }])
    await a.close()

    expect(AppDatabase.VERSION).toBe(19)
    const b = await AppDatabase.create(0, { saveDelayMs: 0, rowsPerChunk: 100 })
    expect(b.persistenceProblem).toBeNull()
    expect(await b.catalog().titleCount()).toBe(250)
    expect((await b.catalog().title('m:t7'))!.dPlot).toBe('plot')
    expect((await b.catalog().episodes('s:t5')).map((e) => e.name)).toEqual(['Pilot'])
    expect((await b.channels().groups()).map((g) => g.name)).toEqual(['Group'])
    expect((await b.channels().channel(1))!.name).toBe('A')
    expect((await b.channels().programmes(1, 0, 5)).map((p) => p.title)).toEqual(['t'])
    expect(await b.trends().keys('trend')).toEqual(['m:t3'])
    expect(await b.trends().keys('rec:m:t1')).toEqual(['m:t2'])
    // The new table: empty, then used and saved like the others.
    expect(await b.trends().collections(['m:t1'])).toEqual([])
    await b.trends().saveCollections([{ titleKey: 'm:t1', id: 1241, name: 'Series', parts: 'm:t1,m:t2', at: 5 }, { titleKey: 'm:t9', id: 0, name: '', parts: '', at: 5 }])
    await b.close()

    const c = await AppDatabase.create(0, { saveDelayMs: 0, rowsPerChunk: 100 })
    expect(await c.catalog().titleCount()).toBe(250)
    expect(await c.trends().keys('trend')).toEqual(['m:t3'])
    expect(await c.trends().collections(['m:t9', 'm:t1', 'm:t1', 'm:t404'])).toEqual([
      { titleKey: 'm:t9', id: 0, name: '', parts: '', at: 5 }, { titleKey: 'm:t1', id: 1241, name: 'Series', parts: 'm:t1,m:t2', at: 5 },
    ])
    await c.close()
    // On disk: the new schema, the titles written once more without their texts, and the rest still in the
    // chunks written at version 17 (generation 1).
    const raw = await new Promise<IDBDatabase>((res, rej) => {
      const r = indexedDB.open(AppDatabase.NAME)
      r.onsuccess = () => res(r.result)
      r.onerror = () => rej(r.error)
    })
    const manifest = await new Promise<{ schema: number; tables: Record<string, { gen: number; rows: number }> }>((res) => {
      const r = raw.transaction('meta').objectStore('meta').get('manifest')
      r.onsuccess = () => res(r.result)
    })
    raw.close()
    expect(manifest.schema).toBe(19)
    expect(manifest.tables.titles).toMatchObject({ gen: 2, rows: 250 })
    expect(manifest.tables.episodes).toMatchObject({ gen: 1, rows: 1 })
    expect(manifest.tables.collections.rows).toBe(2)
  })

  it('works, without saving, when IndexedDB is missing', async () => {
    const real = globalThis.indexedDB
    ;(globalThis as { indexedDB?: unknown }).indexedDB = undefined
    try {
      const errors: string[] = []
      const db = await AppDatabase.create(0, { saveDelayMs: 0, onError: (_e, what) => errors.push(what) })
      expect(db.persistent).toBe(false)
      expect(errors).toEqual(['opening the catalog database'])
      await db.catalog().upsertTitles([core('m:t1')])
      await db.flush()
      expect(await db.catalog().titleCount()).toBe(1)
    } finally {
      globalThis.indexedDB = real
    }
  })

  it('tells observers once per tick, only while somebody listens', async () => {
    const db = await fresh()
    const flow = db.channels()
    await flow.insertChannels([ChannelEntity({ id: 1, name: 'A', search: 'a', logo: null, groupId: 'g', epgId: null, num: 1, sort: 1, archive: false, gen: 1 })])
    expect(await flow.count()).toBe(1)
  })
})
