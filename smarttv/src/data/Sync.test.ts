import 'fake-indexeddb/auto'
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { Language } from '../core/Language'
import { ContentPrefs } from '../core/Taxonomy'
import { Mark } from '../core/Text'
import { Texts } from '../ui/Texts'
import { Http } from '../kit/http'
import { AppDatabase } from './db/AppDatabase'
import { TitleCore, fingerprint } from './db/Entities'
import { MemoryStorage, Prefs } from './Prefs'
import { versionParts } from './AudioSplit'
import { COPY, Catalog, SAME, Version, dubbedIn, soundOf } from './Catalog'
import { CATALOG_FORMAT, Listing, SHARPER, SyncManager, SyncState, copyDesc, filmAlts, listingScore, seriesAlts, yearApart } from './Sync'
import { Wanted } from './Wanted'
import { Source, XtreamClient } from './xtream/Xtream'

beforeAll(() => {
  Texts.init('en')
})
afterEach(() => vi.unstubAllGlobals())

describe('SharperVersionTest', () => {
  const main = new Listing(1, Language.DUTCH, true, null)

  it('aFilmIn4kFromAListingForTheSameLanguageIsMarked', () => {
    const out = filmAlts(main, [
      new Listing(2, Language.DUTCH, true, '4K', null, 0, false, 'mkv'),
      new Listing(3, Language.ENGLISH, true, null, null, 1, false, 'mp4'),
      new Listing(4, Language.ENGLISH, true, 'Dolby Vision', null, 1, false, 'mkv'),
    ], 4)
    expect(out).toEqual(['2;mkv;4K;same', '3;mp4;copy;en', '4;mkv;copy;en Dolby Vision'])
  })

  it('aMultiOrOtherLanguage4kIsNotMarked', () => {
    const out = filmAlts(main, [new Listing(2, Language.DUTCH, false, '4K'), new Listing(5, Language.FLEMISH, true, 'Dolby Vision')], 4)
    expect(out).toEqual(['2;;4K', '5;;Dolby Vision'])
  })

  /** "MULTI" is what the provider says a file is: those copies say so, a plain one is never a guess. */
  it('multiCopiesAreNamedAsTheProviderDoes', () => {
    const multi = (id: number, quality: string | null = null) => new Listing(id, Language.DUTCH, false, quality, null, 0, false, null, true)
    expect(filmAlts(main, [multi(2), multi(3, '4K'), multi(4, 'HEVC'), new Listing(5, Language.DUTCH, false, null)], 4)).toEqual([
      '2;;copy;multi', '3;;4K;multi', '4;;copy;multi HEVC', '5;;copy;',
    ])
    // The one that plays says so too: with Dutch first it comes before an English listing.
    expect(filmAlts(multi(2), [multi(3, '4K'), new Listing(4, Language.ENGLISH, true, null, null, 1), new Listing(5, Language.DUTCH, false, null)], 4)).toEqual([
      '2;;main;multi', '3;;4K;multi', '4;;en', '5;;copy;',
    ])
    const playing = [new Version(2, null, 'original', 'multi'), new Version(6, null, '4K')]
    expect([0, 1].map((i) => versionParts(playing, i))).toEqual([['multi', ''], ['', '4K']])
    const all = [new Version(1, null, 'original'), new Version(3, null, '4K', 'multi'), new Version(2, null, COPY, 'multi'), new Version(4, null, COPY, 'multi HEVC')]
    expect([1, 2, 3].map((i) => versionParts(all, i))).toEqual([['multi', '4K'], ['multi', ''], ['multi', 'HEVC']])
  })

  it('nothingIsMarkedWhenThePlayingListingNamesNoLanguage', () => {
    expect(filmAlts(new Listing(1, Language.DUTCH, false, null), [new Listing(2, Language.DUTCH, true, '4K')], 4)).toEqual(['2;;4K'])
  })

  /** A Dutch copy of a film is in English as well: the English one is no button, but stays in the player's list. */
  it('anotherLanguageIsAChoiceOnlyWhereItSoundsDifferent', () => {
    const plain = (id: number, l: Language, lang = 0) => new Listing(id, l, true, null, null, lang)
    const en = plain(2, Language.ENGLISH, 1)
    expect(filmAlts(main, [en], 4)).toEqual(['2;;copy;en'])
    expect(filmAlts(plain(1, Language.ENGLISH), [plain(2, Language.DUTCH, 1)], 4)).toEqual(['2;;copy;nl'])
    // Dubbed without saying so: German, and children's films.
    expect(filmAlts(plain(1, Language.GERMAN), [en], 4)).toEqual(['2;;en'])
    expect(filmAlts(main, [plain(2, Language.GERMAN, 1)], 4)).toEqual(['2;;de'])
    expect(filmAlts(main, [en], 4, true)).toEqual(['2;;en'])
    // The Dutch copy says it is dubbed, or says nothing at all.
    expect(filmAlts(new Listing(1, Language.DUTCH, true, null, null, 0, true), [en], 4)).toEqual(['2;;en'])
    expect(filmAlts(new Listing(1, Language.DUTCH, false, null), [en], 4)).toEqual(['2;;en'])
  })

  /** "2026 Movies (Sub)" and "(Dub)" of one film: both can be chosen, and each says what it is. */
  it('dubbedAndSubtitledCopiesAreVersions', () => {
    const sub = new Listing(1, Language.PERSIAN, true, null, Mark.SUB)
    const dub = new Listing(2, Language.PERSIAN, true, null, Mark.DUB)
    expect(filmAlts(sub, [dub, new Listing(2, Language.PERSIAN, true, '4K', Mark.DUB)], 4).slice(0, 2)).toEqual(['1;;main;sub:fa', '2;;dub:fa'])
    expect(filmAlts(sub, [new Listing(3, Language.PERSIAN, true, null)], 4)).toEqual(['1;;main;sub:fa', '3;;original'])
    // Without a mark on either there is nothing to say: the lists stay as they were.
    expect(filmAlts(main, [new Listing(9, Language.DUTCH, true, null)], 4)).toEqual(['9;;copy;'])
  })

  /** What is heard in the version that plays, and the language a dub is in. */
  it('soundOfTheVersionThatPlays', () => {
    const all = [new Version(1, null, 'dub:fa'), new Version(2, null, '4K', SAME), new Version(3, null, '4K'), new Version(4, null, 'original')]
    expect([0, 1, 2, 3, 9].map((i) => soundOf(all, i))).toEqual(['dub:fa', 'dub:fa', null, 'original', null])
    // A copy the provider says nothing about, or only its quality, is the title's own one elsewhere.
    const copies = [new Version(1, null, 'sub:fa'), new Version(2, null, COPY, ''), new Version(3, null, COPY, '4K'), new Version(4, null, COPY, 'dub:fa'), new Version(5, null, COPY, 'multi')]
    expect([1, 2, 3].map((i) => soundOf(copies, i))).toEqual([copies[0]!.sound, copies[0]!.sound, 'dub:fa'])
    expect(soundOf(copies, 4)).toBe(copies[4]!.sound)
    expect(['dub:fa', 'dub', 'original', null].map(dubbedIn)).toEqual(['fa', 'nl', null, null])
  })

  /** A subtitled and a dubbed copy that disagree by one year are one film; anything less sure stays as it is. */
  it('aSubtitledAndADubbedCopyAYearApartAreOneFilm', () => {
    const pairs = (...of: [string, ...(Mark | null)[]][]) => yearApart(new Map(of.map(([key, ...marks]) => [key, new Set(marks)] as const)))
    expect(pairs(['m:n:v for vendetta:2006', Mark.DUB], ['m:n:v for vendetta:2005', Mark.SUB])).toEqual([['m:n:v for vendetta:2005', 'm:n:v for vendetta:2006']])
    // Two subtitled ones, or one that says nothing: maybe a film and its remake.
    expect(pairs(['m:n:a:2005', Mark.SUB], ['m:n:a:2006', Mark.SUB])).toEqual([])
    expect(pairs(['m:n:a:2005', null], ['m:n:a:2006', Mark.DUB])).toEqual([])
    expect(pairs(['m:n:a:2005', Mark.SUB, Mark.DUB], ['m:n:a:2006', Mark.DUB])).toEqual([])
    // Further apart, three of one name, without a year, or known by number.
    expect(pairs(['m:n:a:2005', Mark.SUB], ['m:n:a:2007', Mark.DUB])).toEqual([])
    expect(pairs(['m:n:a:2005', Mark.SUB], ['m:n:a:2006', Mark.DUB], ['m:n:a:2007', Mark.DUB])).toEqual([])
    expect(pairs(['m:n:a:0', Mark.SUB], ['m:n:a:1', Mark.DUB])).toEqual([])
    expect(pairs(['m:t1', Mark.SUB], ['m:t2', Mark.DUB])).toEqual([])
  })
})

// The two tests of UserDataTest.kt that are about the listings (the rest is Library's).
describe('UserDataTest (listings)', () => {
  /** The Dutch listing is what plays; MULTI and English only when there is no Dutch one. */
  it('dutchListingComesFirst', () => {
    const nl = listingScore(0, true, false, null)
    const nl4k = listingScore(0, true, false, '4K')
    const multi = listingScore(0, false, false, null)
    const en = listingScore(1, true, false, null)
    expect(nl).toBeLessThan(nl4k)
    expect(nl4k, 'a Dutch 4K listing beats a MULTI one').toBeLessThan(multi)
    expect(multi).toBeLessThan(en)
    expect(listingScore(0, true, true, '4K')).toBeLessThan(multi)
  })

  /** A sharper listing is a choice only in exactly the same language; everything else is a copy that says what it is. */
  it('sharperSeriesListingInTheSameLanguageIsAChoice', () => {
    const nl = new Listing(1, Language.DUTCH, true, null)
    const nl4k = new Listing(2, Language.DUTCH, true, '4K')
    const multi4k = new Listing(3, Language.DUTCH, false, '4K', null, 0, false, null, true)
    const en4k = new Listing(4, Language.ENGLISH, true, '4K', null, 1)
    const be4k = new Listing(5, Language.FLEMISH, true, '4K')
    const nlHevc = new Listing(6, Language.DUTCH, true, 'HEVC')
    expect(seriesAlts(nl, [nl4k, multi4k, en4k, be4k], 4)).toEqual(['2;;4K', '3;;copy;multi 4K', '4;;copy;en 4K', '5;;copy;vl 4K'])
    // Only what the provider calls MULTI is; a listing it says nothing about is just another one.
    expect(seriesAlts(nl, [new Listing(3, Language.DUTCH, false, '4K')], 4)).toEqual(['3;;copy;other 4K'])
    expect(seriesAlts(nl, [nlHevc], 4)).toEqual(['6;;copy;HEVC']) // HEVC is lighter, not sharper
    expect(seriesAlts(nl, [nl4k, new Listing(7, Language.DUTCH, true, 'Dolby Vision')], 4).slice().sort()).toEqual(['2;;4K', '7;;Dolby Vision'].sort())
    // Playing a MULTI listing (no Dutch one): no choice can be said to be the same language.
    expect(seriesAlts(new Listing(9, Language.DUTCH, false, null, null, 0, false, null, true), [new Listing(2, Language.DUTCH, false, '4K')], 4)).toEqual(['9;;main;multi', '2;;copy;4K'])
    // The one that plays is already 4K: nothing to step up to.
    expect(seriesAlts(nl4k, [nl], 4)).toEqual(['1;;copy;'])
    // A choice always fits, the copies fill up what is left.
    const many = Array.from({ length: 11 }, (_v, i) => new Listing(10 + i, Language.ENGLISH, true, null, null, 1))
    expect(seriesAlts(nl, [nl4k, ...many], 4)).toHaveLength(4)
  })
})

// Not in the Kotlin tests: how a series' other listings turn into choices and copies.
describe('seriesAlts', () => {
  const main = new Listing(1, Language.DUTCH, true, null)

  it('offers a sharper listing in the same language as a choice, Dolby Vision first, and the rest as copies', () => {
    const out = seriesAlts(
      main,
      [
        new Listing(2, Language.DUTCH, true, '4K'), new Listing(3, Language.DUTCH, true, 'Dolby Vision'), new Listing(4, Language.ENGLISH, true, null, null, 1),
        new Listing(5, Language.DUTCH, false, '4K'), new Listing(1, Language.DUTCH, true, null),
      ],
      4,
    )
    expect(out).toEqual(['3;;Dolby Vision', '2;;4K', `4;;${COPY};en`, `5;;${COPY};other 4K`])
  })

  it('never offers a choice when the playing listing names no language', () => {
    const out = seriesAlts(new Listing(1, Language.DUTCH, false, null), [new Listing(2, Language.DUTCH, true, '4K')], 4)
    expect(out).toEqual([`2;;${COPY};nl 4K`])
  })

  it('keeps at most [max] lines, choices first', () => {
    const others = [2, 3, 4, 5, 6].map((id) => new Listing(id, Language.ENGLISH, true, null, null, 1))
    expect(seriesAlts(main, others, 3)).toHaveLength(3)
    expect(seriesAlts(main, [new Listing(2, Language.DUTCH, true, '4K'), ...others], 1)).toEqual(['2;;4K'])
  })

  it('names a copy by what it is next to the one that plays', () => {
    expect(copyDesc(new Listing(2, Language.DUTCH, true, null), main)).toBe('')
    expect(copyDesc(new Listing(2, Language.FLEMISH, true, null), main)).toBe('vl')
    expect(copyDesc(new Listing(2, Language.ENGLISH, true, '4K', null, 1), main)).toBe('en 4K')
    expect(copyDesc(new Listing(2, Language.DUTCH, false, null), new Listing(1, Language.DUTCH, false, null))).toBe('')
  })

  it('scores a listing: language, then labelled, then dub, then quality (lowest plays)', () => {
    expect(listingScore(0, true, false, null)).toBe(0)
    expect(listingScore(0, true, false, '4K')).toBe(4)
    expect(listingScore(0, false, false, null)).toBe(50)
    expect(listingScore(1, true, true, '4K')).toBe(114)
    expect(SHARPER).toEqual(['Dolby Vision', '4K'])
    expect(SAME).toBe('same')
  })
})

// ---- the whole update against a fake provider ---------------------------------------------------

interface Fake {
  account?: () => unknown
  vodCats?: unknown[]
  seriesCats?: unknown[]
  liveCats?: unknown[]
  vod?: unknown[] | string | Uint8Array
  series?: unknown[] | string
  live?: unknown[]
  /** Action that answers with a server error. */
  failOn?: string
  /** The answer to this action stops halfway. */
  cutOff?: string
  /** Bytes per piece of the answer (default: all at once). */
  piece?: number
}

const CATS = {
  vodCats: [{ category_id: '1', category_name: 'NL┃ Films' }, { category_id: '2', category_name: 'EN┃ Films' }, { category_id: '3', category_name: 'NL┃ 4K Films' }],
  seriesCats: [{ category_id: '10', category_name: 'NL┃ Series' }],
  liveCats: [{ category_id: '20', category_name: 'NL┃ Zenders' }, { category_id: '21', category_name: 'EN┃ Channels' }],
}

const account = () => ({ user_info: { auth: 1, status: 'Active', exp_date: String(Math.floor(Date.now() / 1000) + 86400), max_connections: '1' }, server_info: {} })

function provider(f: Fake) {
  const asked: string[] = []
  const answers = () => f
  vi.stubGlobal('fetch', async (u: string) => {
    const url = new URL(u)
    const action = url.searchParams.get('action')
    asked.push(action ?? 'account')
    const cur = answers()
    if (cur.failOn === action) return new Response('nope', { status: 500 })
    let body: unknown
    switch (action) {
      case null: body = (cur.account ?? account)(); break
      case 'get_vod_categories': body = cur.vodCats ?? CATS.vodCats; break
      case 'get_series_categories': body = cur.seriesCats ?? CATS.seriesCats; break
      case 'get_live_categories': body = cur.liveCats ?? CATS.liveCats; break
      case 'get_vod_streams': body = cur.vod ?? []; break
      case 'get_series': body = cur.series ?? []; break
      case 'get_live_streams': body = cur.live ?? []; break
      default: body = {}
    }
    const text = body instanceof Uint8Array ? '' : typeof body === 'string' ? body : JSON.stringify(body)
    // Between two titles, where a reader that only looks for whole ones notices nothing.
    const bytes = body instanceof Uint8Array ? body : new TextEncoder().encode(cur.cutOff === action ? text.slice(0, text.indexOf('},{') + 2) : text)
    const size = cur.piece ?? bytes.length
    // Piece by piece when asked for, as a provider does: the whole list at once would hold the app up.
    let at = 0
    const stream = new ReadableStream<Uint8Array>({
      pull(c) {
        if (at < bytes.length) c.enqueue(bytes.slice(at, (at += size)))
        else c.close()
      },
    })
    return new Response(stream, { status: 200 })
  })
  return { asked, fake: f }
}

let dbs = 100
async function setup() {
  const db = await AppDatabase.create(dbs++, { saveDelayMs: 0 })
  const prefs = new Prefs(new MemoryStorage())
  const client = new XtreamClient(new Http({ transport: 'fetch', rewrite: (u) => u }))
  let changed = 0
  const sync = new SyncManager(db, client, prefs, () => changed++)
  return { db, prefs, sync, changes: () => changed }
}
const src = new Source('http://p.example:8080', 'ann', 'secret')

const film = (id: number, name: string, cat: string, o: Record<string, unknown> = {}) => ({
  stream_id: id, name, category_id: cat, stream_icon: `http://img/${id}.jpg`, container_extension: 'mkv', added: '1700000000', rating: '7.5', tmdb: String(1000 + id), ...o,
})
const show = (id: number, name: string, o: Record<string, unknown> = {}) => ({
  series_id: id, name, category_id: '10', cover: `http://img/s${id}.jpg`, last_modified: '1700000000', rating: '8', tmdb: String(5000 + id), ...o,
})

describe('SyncManager', () => {
  it('stores films, series and channels with the right keys, language and merged versions', async () => {
    const { db, sync, prefs, changes } = await setup()
    provider({
      vod: [
        film(1, 'NL┃ The Matrix (1999)', '1'),
        film(2, 'EN┃ The Matrix (1999)', '2'),
        film(3, 'The Matrix 4K (1999)', '3'),
        film(4, 'Zonder Nummer (2020)', '1', { tmdb: '' }),
      ],
      series: [show(7, 'Landman (2024)')],
      live: [{ stream_id: 100, name: 'NL┃ NPO 1', category_id: '20', epg_channel_id: 'npo1', tv_archive: 1, tv_archive_duration: '3' }, { stream_id: 101, name: 'BBC One', category_id: '21' }],
    })
    const result = await sync.sync(src)
    expect(result.isSuccess).toBe(true)
    expect(sync.state.value).toBe(SyncState.Idle)
    expect(changes()).toBe(1)
    expect(sync.version.value).toBe(1)
    const matrix = (await db.catalog().title('m:t1001'))!
    expect(matrix).toBeTruthy()
    // The same film appeared as m:t1001 (NL), m:t1002 (EN), m:t1003 (4K): three TMDB numbers, three titles.
    expect(await db.catalog().titleCount()).toBe(5)
    expect((await db.catalog().title('m:n:zonder nummer:2020'))!.name).toBe('Zonder Nummer')
    expect((await db.catalog().title('s:t5007'))!.kind).toBe(1)
    const channels = await db.channels().all()
    // English channels are off by default (the viewer's English-live setting), so BBC One is not kept.
    expect(channels.map((c) => [c.id, c.num, c.archiveDays])).toEqual([[100, 1, 3]])
    expect((await db.channels().groups()).map((g) => g.name)).toEqual(['Zenders'])
    expect(await prefs.catalogFormat()).toBe(CATALOG_FORMAT)
    expect(await prefs.lastSyncNow()).toBeGreaterThan(0)
  })

  it('counts what the provider has per language, and shows a film whose copies disagree by a year once', async () => {
    const { db, sync, prefs } = await setup()
    await prefs.saveContent(new ContentPrefs([Language.PERSIAN, Language.ENGLISH], prefs.content.value.tv))
    const none = { tmdb: '' }
    provider({
      vodCats: ['Irani New Movies', 'Irani Classic Movies', '2026 Movies (Sub)', '2026 Movies (Dub)', 'Turkish Movies'].map((category_name, i) => ({ category_id: String(i + 1), category_name })),
      vod: [
        film(1, 'V for Vendetta (2005)', '3', none), film(2, 'V for Vendetta (2006)', '4', none),
        film(3, 'Klute (1971)', '3', none), film(4, 'Kara (2020)', '5', none), film(5, 'Kept (2020)', '4', { ...none, is_adult: '1' }),
      ],
    })
    expect((await sync.sync(src)).isSuccess).toBe(true)
    const vendetta = (await db.catalog().title('m:n:v for vendetta:2005'))!
    expect(vendetta.alts).toMatch(/dub:fa|sub:fa/)
    expect(await db.catalog().title('m:n:v for vendetta:2006')).toBeNull()
    expect(await db.catalog().titleCount()).toBe(2)
    // Turkish is counted too, though this viewer does not follow it: Settings offers what there is.
    expect(Array.from(prefs.languageCounts.value).map(([l, n]) => l.name + n).sort()).toEqual(['PERSIAN3', 'TURKISH1'])
  })

  it('finds what is only there in another language when asked, and keeps it up to date', async () => {
    const { db, sync, prefs } = await setup()
    const catalog = new Catalog(db, null as never, prefs)
    const sirat = film(1, 'Sirat (2025)', '5')
    const list = [sirat, film(2, 'Sirat Two (2025)', '2'), film(3, 'Sirat Three (2025)', '2'), film(4, 'Sirat Three (2025)', '5', { tmdb: '1003' })]
    provider({ vodCats: [...CATS.vodCats, { category_id: '5', category_name: 'Turkish Movies' }], vod: list })
    expect((await sync.sync(src)).isSuccess).toBe(true)
    const w = new Wanted({ text: 'sirat' })
    const shown = async () => (await catalog.find(w, 10)).map((c) => c.key).sort()
    expect(await shown()).toEqual(['m:t1002', 'm:t1003'])

    const found = await catalog.elsewhere(w)
    expect(found.map((it) => [it.card.key, it.languages])).toEqual([['m:t1001', [Language.TURKISH]]])
    // It is there to open and play, and nowhere else.
    expect((await db.catalog().title('m:t1001'))!.sourceId).toBe(1)
    expect(await shown()).toEqual(['m:t1002', 'm:t1003'])
    expect(await db.catalog().titleCount()).toBe(2)
    expect((await catalog.byKeys(['m:t1001'])).size).toBe(1)
    expect((await catalog.listed(['m:t1001'])).size).toBe(0)

    // The provider puts it up again under another number, and later takes it down.
    sirat.stream_id = 9
    expect((await sync.sync(src)).isSuccess).toBe(true)
    expect((await db.catalog().title('m:t1001'))!.sourceId).toBe(9)
    list.shift()
    expect((await sync.sync(src)).isSuccess).toBe(true)
    expect(await db.catalog().title('m:t1001')).toBeNull()
    expect(await catalog.elsewhere(w)).toEqual([])
  })

  it('leaves out copies with subtitles in the picture in a language the viewer does not follow', async () => {
    const { db, sync, prefs } = await setup()
    await prefs.saveContent(new ContentPrefs([Language.DUTCH, Language.ENGLISH], prefs.content.value.tv))
    const none = { tmdb: '' }
    provider({
      vodCats: ['Irani New Movies', 'Irani Classic Movies', '2026 Movies (Sub)', '2026 Movies (Dub)', 'Popular Movies'].map((category_name, i) => ({ category_id: String(i + 1), category_name })),
      vod: [film(1, 'Klute (1971)', '3', none), film(2, 'Kara (2020)', '3', none), film(3, 'Kara (2020)', '5', none), film(4, 'Hamilton (2020) ˢᵘᵇ', '5', none)],
    })
    expect((await sync.sync(src)).isSuccess).toBe(true)
    expect(await db.catalog().titleCount()).toBe(1)
    const kara = (await db.catalog().title('m:n:kara:2020'))!
    expect([kara.sourceId, kara.alts]).toEqual([3, null])
  })

  it('merges one film seen in several categories: the home language plays, English stays as a version', async () => {
    const { db, sync } = await setup()
    provider({
      vod: [film(1, 'NL┃ Dune (2021)', '1', { tmdb: '438631' }), film(2, 'EN┃ Dune (2021)', '2', { tmdb: '438631', container_extension: 'mp4' }), film(3, 'NL┃ Dune 4K (2021)', '3', { tmdb: '438631' })],
    })
    await sync.sync(src)
    const t = (await db.catalog().title('m:t438631'))!
    expect(t.sourceId).toBe(1)
    expect(t.lang).toBe(0)
    expect(await db.catalog().titleCount()).toBe(1)
    expect(t.alts!.split('\n')).toEqual(['2;mp4;copy;en', '3;mkv;4K;same'])
  })

  it('a film listed under another one\'s number is a film of its own, whatever languages a device follows', async () => {
    const doomsday = { tmdb: '1003596' }
    const vod = [
      film(1, 'EN┃ Avengers: Doomsday (2026)', '2', doomsday),
      film(2, 'NL┃ Avengers: Endgame Encore (2026)', '1', doomsday),
      film(3, 'EN┃ Avengers: Endgame Encore 4K (2026)', '2', doomsday),
      film(4, 'NL┃ Avengers: Endgame (2019)', '1', { tmdb: '299534' }),
      film(5, 'EN┃ Avengers: Endgame (2019)', '2', { tmdb: '299534' }),
      film(6, 'NL┃ Binnenstebuiten 2 (2024)', '1', { tmdb: '1022789' }),
      film(7, 'EN┃ Inside Out 2 (2024)', '2', { tmdb: '1022789' }),
      film(8, 'EN┃ Avengers: Doomsday 4K (2026)', '2', doomsday),
    ]
    for (const languages of [[Language.DUTCH, Language.ENGLISH], [Language.ENGLISH, Language.DUTCH], [Language.ENGLISH]]) {
      const { db, sync, prefs } = await setup()
      await prefs.saveContent(new ContentPrefs(languages, prefs.content.value.tv))
      provider({ vod })
      expect((await sync.sync(src)).isSuccess).toBe(true)
      const files = async (key: string) => {
        const t = (await db.catalog().title(key))!
        return [t.name, t.sourceId, ...(t.alts ?? '').split('\n').map((l) => parseInt(l, 10)).filter((id) => id > 0 && id !== t.sourceId)]
      }
      expect(await files('m:t1003596')).toEqual(['Avengers: Doomsday', 1, 8])
      expect((await files('m:n:avengers endgame encore:2026'))[0]).toBe('Avengers: Endgame Encore')
      expect(await db.catalog().titleCount()).toBe(4)
      // The same list again changes nothing.
      const gen = (await db.catalog().title('m:t1003596'))!.gen
      await sync.sync(src)
      expect((await db.catalog().title('m:t1003596'))!.gen).toBe(gen)
    }
  })

  it('takes the Encore out of Doomsday as a provider really lists them', async () => {
    const doomsday = { tmdb: '1003596' }
    const { db, sync } = await setup()
    provider({
      vod: [
        film(1, 'MULTI┃ Avengers Endgame Encore (2026)', '2', doomsday),
        film(2, 'NL┃ Avengers: Doomsday - 2026', '1', doomsday),
        film(3, 'NL┃ Avengers Endgame Encore 2026', '1', doomsday),
        film(4, 'EN┃ Avengers: Doomsday - 2026', '2', doomsday),
        film(5, 'EN┃ Avengers: Endgame Encore (2026)', '2', { tmdb: '' }),
      ],
    })
    await sync.sync(src)
    const t = (await db.catalog().title('m:t1003596'))!
    expect([t.name, t.sourceId]).toEqual(['Avengers: Doomsday', 2])
    expect(t.alts ?? '').not.toMatch(/^(1|3|5);/m)
    expect((await db.catalog().title('m:n:avengers endgame encore:2026'))!.sourceId).toBe(3)
    expect(await db.catalog().titleCount()).toBe(2)
  })

  it('asks TMDB again about a film that went by the other one\'s name', async () => {
    const { db, sync } = await setup()
    const doomsday = { tmdb: '1003596' }
    const vod = [film(2, 'NL┃ Avengers: Endgame Encore (2026)', '1', doomsday)]
    provider({ vod })
    await sync.sync(src)
    expect((await db.catalog().title('m:t1003596'))!.sourceId).toBe(2)
    await db.catalog().setTmdb('m:t1003596', '', null, 0, null, 'nl-NL', null, 0, '', '', '', 1)
    provider({ vod: [film(1, 'EN┃ Avengers: Doomsday (2026)', '2', doomsday), ...vod] })
    await sync.sync(src)
    const t = (await db.catalog().title('m:t1003596'))!
    expect([t.name, t.sourceId, t.tmdbAt]).toEqual(['Avengers: Doomsday', 1, 0])
  })

  describe('a film that had the description and picture of the one listed under its number', () => {
    const doomsday = { tmdb: '1003596' }
    const encore = film(2, 'NL┃ Avengers: Endgame Encore (2026)', '1', { ...doomsday, stream_icon: 'http://p/encore.jpg', plot: 'Encore, says the list', backdrop_path: ['http://p/encore-list.jpg'] })
    const key = 'm:t1003596'
    const fromEncore = (db: AppDatabase) => db.catalog().setDetail(key, 'Encore, says its page', 'http://p/encore-page.jpg', 1, 10_860, 'Encore cast', 'Encore director', 'encore-trailer', 5)
    const texts = async (db: AppDatabase) => {
      const t = (await db.catalog().title(key))!
      return [t.name, t.poster, t.pPlot, t.pBackdrop, t.dPlot, t.dBackdrop, t.actors, t.director, t.trailer, t.durationSecs, t.enriched, t.detailAt, t.tmdbAt]
    }
    const clean = (poster: string | null) => ['Avengers: Doomsday', poster, null, null, null, null, null, null, null, 0, 0, 0, 0]

    it('loses them once it goes by its own name', async () => {
      const { db, sync } = await setup()
      provider({ vod: [encore] })
      await sync.sync(src)
      await fromEncore(db)
      await db.catalog().setTmdb(key, '', null, 0, null, 'nl-NL', null, 0, '', '', '', 1)
      provider({ vod: [film(1, 'NL┃ Avengers: Doomsday - 2026', '1', { ...doomsday, stream_icon: '' }), encore] })
      await sync.sync(src)
      expect(await texts(db)).toEqual(clean(null))
    })

    it('also when it kept its place in the list, and only the name changed', async () => {
      const { db, sync } = await setup()
      provider({ vod: [encore] })
      await sync.sync(src)
      await fromEncore(db)
      await db.catalog().setTmdb(key, '', null, 0, null, 'nl-NL', null, 0, '', '', '', 1)
      provider({ vod: [film(2, 'NL┃ Avengers: Doomsday - 2026', '1', doomsday)] })
      await sync.sync(src)
      expect(await texts(db)).toEqual(clean('http://img/2.jpg'))
    })

    it('loses them once after the update of the app, when the name was right already', async () => {
      const { db, sync, prefs } = await setup()
      provider({ vod: [film(1, 'NL┃ Avengers: Doomsday - 2026', '1', doomsday), encore, film(3, 'NL┃ Other (2020)', '1', { tmdb: '7' })] })
      await sync.sync(src)
      const wrong = async () => {
        await fromEncore(db)
        await db.catalog().setDetail('m:t7', 'Its own', null, 0, 60, null, null, null, 5)
        await db.catalog().setTmdb(key, '', null, 0, null, 'nl-NL', null, 0, '', '', '', 1)
      }
      await wrong()
      await prefs.markSynced(8)
      await sync.sync(src)
      expect(await texts(db)).toEqual(clean('http://img/1.jpg'))
      expect((await db.catalog().title('m:t7'))!.dPlot).toBe('Its own')
      // From then on what its page says stays.
      await wrong()
      await sync.sync(src)
      expect((await db.catalog().title(key))!.dPlot).toBe('Encore, says its page')
    })

    it('keeps everything when only the writing of the name changed, and TMDB\'s answer always', async () => {
      const { db, sync } = await setup()
      provider({ vod: [film(1, 'NL┃ Spiderman: No Way Home (2021)', '1', { tmdb: '9' }), film(2, 'NL┃ Binnenstebuiten 2 (2024)', '1', { tmdb: '8' })] })
      await sync.sync(src)
      for (const k of ['m:t9', 'm:t8']) {
        await db.catalog().setDetail(k, 'Page', null, 0, 60, null, null, null, 5)
        await db.catalog().setTmdb(k, 'http://t/p.jpg', 'http://t/b.jpg', 0, 'TMDB', 'nl-NL', null, 90, '', '', '', 1)
      }
      provider({ vod: [film(1, 'NL┃ Spider-Man: No Way Home (2021)', '1', { tmdb: '9' }), film(2, 'NL┃ Inside Out 2 (2024)', '1', { tmdb: '8' })] })
      await sync.sync(src)
      const [a, b] = [(await db.catalog().title('m:t9'))!, (await db.catalog().title('m:t8'))!]
      expect([a.name, a.dPlot, a.lPlot, a.tmdbAt]).toEqual(['Spider-Man: No Way Home', 'Page', 'TMDB', 1])
      expect([b.name, b.dPlot, b.lPlot, b.tmdbAt]).toEqual(['Inside Out 2', null, 'TMDB', 1])
    })
  })

  it('writes nothing when the list is the same, and only what changed otherwise', async () => {
    const { db, sync, changes } = await setup()
    const p = provider({ vod: [film(1, 'NL┃ A (2000)', '1'), film(2, 'NL┃ B (2001)', '1')] })
    await sync.sync(src)
    expect(changes()).toBe(1)
    const before = (await db.catalog().title('m:t1001'))!
    await db.catalog().setDetail('m:t1001', 'detail', null, 0, 100, null, null, null, 5)
    await sync.sync(src)
    expect(changes()).toBe(1) // nothing changed: the screens keep what they show
    // One title changed (a new poster): only that one is written, the other keeps its detail.
    p.fake.vod = [film(1, 'NL┃ A (2000)', '1', { stream_icon: 'http://img/new.jpg' }), film(2, 'NL┃ B (2001)', '1')]
    await sync.sync(src)
    expect(changes()).toBe(2)
    const a = (await db.catalog().title('m:t1001'))!
    expect(a.poster).toBe('http://img/new.jpg')
    expect(a.dPlot).toBe('detail')
    expect(a.coreHash).not.toBe(before.coreHash)
  })

  it('removes titles the provider dropped, and moves what was known to a title that came back under a new number', async () => {
    const { db, sync } = await setup()
    const p = provider({ vod: [film(1, 'NL┃ A (2000)', '1', { tmdb: '' }), film(2, 'NL┃ B (2001)', '1')] })
    await sync.sync(src)
    await db.catalog().carryOver('m:n:a:2000', null, null, null, 'http://tmdb/poster.jpg', 'http://tmdb/bd.jpg', 0, null, null, null, null)
    // A now has its TMDB number; B is gone.
    p.fake.vod = [film(1, 'NL┃ A (2000)', '1', { tmdb: '77' })]
    await sync.sync(src)
    expect(await db.catalog().title('m:t2')).toBeNull()
    expect(await db.catalog().title('m:t1002')).toBeNull()
    const moved = (await db.catalog().title('m:t77'))!
    expect(moved.tPoster).toBe('http://tmdb/poster.jpg')
    expect(await db.catalog().title('m:n:a:2000')).toBeNull()
  })

  it('leaves the old catalog in place when the update fails half-way', async () => {
    const { db, sync, changes } = await setup()
    const p = provider({ vod: [film(1, 'NL┃ A (2000)', '1'), film(2, 'NL┃ B (2001)', '1')], series: [show(7, 'Landman (2024)')] })
    await sync.sync(src)
    expect(await db.catalog().titleCount()).toBe(3)
    // The next update loses a film and then the series list fails.
    p.fake.vod = [film(1, 'NL┃ A (2000)', '1')]
    p.fake.failOn = 'get_series'
    const result = await sync.sync(src)
    expect(result.isFailure).toBe(true)
    expect(sync.state.value).toBeInstanceOf(SyncState.Failed)
    expect(await db.catalog().titleCount()).toBe(3)
    expect(await db.catalog().title('m:t1002')).toBeTruthy()
    expect(changes()).toBe(1)
    // Next time it works: now the film is gone.
    p.fake.failOn = undefined
    await sync.sync(src)
    expect(await db.catalog().title('m:t1002')).toBeNull()
  })

  it('refuses a stripped list (many posters suddenly missing) and keeps the catalog', async () => {
    const { db, sync } = await setup()
    const many = (poster: boolean) => Array.from({ length: 600 }, (_v, i) => film(i + 1, `NL┃ Film ${i} (2000)`, '1', poster ? {} : { stream_icon: '' }))
    const p = provider({ vod: many(true) })
    await sync.sync(src)
    expect(await db.catalog().titleCount()).toBe(600)
    p.fake.vod = many(false)
    const result = await sync.sync(src)
    expect(result.isFailure).toBe(true)
    expect((sync.state.value as InstanceType<typeof SyncState.Failed>).message).toBe('The provider sent an incomplete list; trying again later.')
    expect((await db.catalog().title('m:t1001'))!.poster).toBe('http://img/1.jpg')
  })

  it('refuses a stripped list that also lost its TMDB numbers, next to a language just chosen', async () => {
    const { db, sync, prefs } = await setup()
    const dutch = Array.from({ length: 600 }, (_v, i) => film(i + 1, `NL┃ Film ${i} (2000)`, '1'))
    const vodCats = [{ category_id: '1', category_name: 'NL┃ Films' }, { category_id: '2', category_name: 'FR┃ FILMS' }]
    const p = provider({ vodCats, vod: dutch })
    await sync.sync(src)
    await prefs.saveContent(new ContentPrefs([Language.DUTCH, Language.FRENCH], prefs.content.value.tv))
    p.fake.vod = dutch.map((it) => ({ ...it, stream_icon: '', tmdb: '' })).concat(Array.from({ length: 1500 }, (_v, i) => film(i + 1001, `FR┃ Autre ${i} (2000)`, '2')))
    expect((await sync.sync(src)).isFailure).toBe(true)
    expect(await db.catalog().titleCount()).toBe(600)
    expect((await db.catalog().title('m:t1001'))!.poster).toBe('http://img/1.jpg')
  })

  it('takes in a language just chosen, also when most of its films have no poster', async () => {
    const { db, sync, prefs } = await setup()
    provider({
      vodCats: [{ category_id: '1', category_name: 'NL┃ Films' }, { category_id: '2', category_name: 'FR┃ V.O. SOUS-TITRES' }],
      vod: Array.from({ length: 600 }, (_v, i) => film(i + 1, `NL┃ Film ${i} (2000)`, '1'))
        .concat(Array.from({ length: 1500 }, (_v, i) => film(i + 1001, `FR┃ Autre ${i} (2000)`, '2', { stream_icon: '' })))
        .concat([film(5000, 'VO|STFR┃ Sirāt (2025)', '2')]),
    })
    await sync.sync(src)
    expect(await db.catalog().titleCount()).toBe(600)
    await prefs.saveContent(new ContentPrefs([Language.DUTCH, Language.FRENCH], prefs.content.value.tv))
    expect((await sync.sync(src)).isSuccess).toBe(true)
    expect(await db.catalog().titleCount()).toBe(2101)
    const film5000 = (await db.catalog().title('m:t6000'))!
    expect([film5000.name, film5000.search]).toEqual(['Sirāt', 'sirat'])
  })

  it('an empty list, or no categories, is not a provider without films: what is stored stays, the rest is updated', async () => {
    const { db, sync } = await setup()
    const p = provider({ vod: [film(1, 'NL┃ A (2000)', '1'), film(2, 'NL┃ B (2001)', '1')], series: [show(7, 'Landman (2024)')] })
    await sync.sync(src)
    expect(await db.catalog().titleCount()).toBe(3)
    p.fake.vod = []
    p.fake.series = [show(7, 'Landman (2024)'), show(8, 'Dark (2017)')]
    expect((await sync.sync(src)).isSuccess).toBe(true)
    expect(await db.catalog().title('m:t1001')).toBeTruthy()
    expect(await db.catalog().titleCount()).toBe(4)
  })

  it('a list that stops halfway fails the update and keeps the catalog', async () => {
    const { db, sync } = await setup()
    const p = provider({ vod: [film(1, 'NL┃ A (2000)', '1'), film(2, 'NL┃ B (2001)', '1')] })
    await sync.sync(src)
    p.fake.cutOff = 'get_vod_streams'
    expect((await sync.sync(src)).isFailure).toBe(true)
    expect(await db.catalog().titleCount()).toBe(2)
  })

  it('keeps a poster an earlier list gave when a later list leaves it out', async () => {
    const { db, sync } = await setup()
    const p = provider({ vod: [film(1, 'NL┃ A (2000)', '1')] })
    await sync.sync(src)
    p.fake.vod = [film(1, 'NL┃ A (2000)', '1', { stream_icon: '', rating: '8' })]
    await sync.sync(src)
    const t = (await db.catalog().title('m:t1001'))!
    expect(t.rating).toBe(8)
    expect(t.poster).toBe('http://img/1.jpg')
  })

  it('works when the answer arrives in small pieces, also through a multi-byte letter', async () => {
    const { db, sync } = await setup()
    provider({ vod: [film(1, 'NL┃ Léon: The Professional (1994)', '1'), film(2, 'NL┃ Ça (2017)', '1')], piece: 7 })
    const result = await sync.sync(src)
    expect(result.isSuccess).toBe(true)
    expect((await db.catalog().title('m:t1001'))!.name).toBe('Léon: The Professional')
    expect((await db.catalog().title('m:t1002'))!.name).toBe('Ça')
  })

  it('does not start a second update while one runs, and says what it is doing', async () => {
    const { sync } = await setup()
    provider({ vod: [film(1, 'NL┃ A (2000)', '1')] })
    const seen: string[] = []
    sync.state.subscribe((s) => {
      if (s instanceof SyncState.Running) seen.push(s.message)
    })
    const first = sync.sync(src, true)
    const second = await sync.sync(src)
    expect(second.isSuccess).toBe(true)
    await first
    expect(seen[0]).toBe('Connecting…')
    expect(seen.length).toBeGreaterThan(5)
  })

  it('stops with the provider message when the account is not active', async () => {
    const { sync, prefs } = await setup()
    provider({ account: () => ({ user_info: { auth: 1, status: 'Expired' } }) })
    const result = await sync.sync(src)
    expect(result.isFailure).toBe(true)
    expect(sync.state.value).toBeInstanceOf(SyncState.Failed)
    expect(prefs.account.value.problem).not.toBeNull()
  })
})

describe('fingerprints stay what the database test pins', () => {
  it('a stored hash equals the fingerprint of the core the sync wrote', async () => {
    const { db, sync } = await setup()
    provider({ vod: [film(1, 'NL┃ A (2000)', '1')] })
    await sync.sync(src)
    const t = (await db.catalog().title('m:t1001'))!
    expect(t.coreHash).toBe(fingerprint(TitleCore({ ...t, coreHash: 0 })))
  })
})

// ---- the long one: 50,000 titles ----------------------------------------------------------------------

describe('a sync of 50,000 titles', () => {
  // The longest block is measured with the real clock, so a busy machine (every test file runs at once)
  // can hold the thread up by itself: a run over the limit is tried again before it counts.
  it('finishes, and never blocks the screen for long', { timeout: 120_000, retry: 2 }, async () => {
    const { db, sync } = await setup()
    const vod = Array.from({ length: 50_000 }, (_v, i) =>
      film(i + 1, `NL┃ Generated Film Number ${i} (${1950 + (i % 75)})`, i % 2 ? '1' : '3', {
        tmdb: i % 5 === 0 ? '' : String(100_000 + i), plot: 'x'.repeat(120), genre: i % 3 ? 'Action' : 'Drama',
      }),
    )
    const body = JSON.stringify(vod)
    // Made ready beforehand: that is the provider's work, not the app's.
    provider({ vod: new TextEncoder().encode(body), piece: 64 * 1024 })
    // How long the thread was held up at a time: a timer that should fire every few ms and shows when it did not.
    let last = Date.now()
    let worst = 0
    const watch = setInterval(() => {
      const now = Date.now()
      worst = Math.max(worst, now - last)
      last = now
    }, 1)
    const t0 = Date.now()
    const result = await sync.sync(src)
    const took = Date.now() - t0
    clearInterval(watch)
    expect(result.isSuccess).toBe(true)
    expect(await db.catalog().titleCount()).toBe(50_000)
    // eslint-disable-next-line no-console
    console.log(`sync of 50,000 titles (${(body.length / 1e6).toFixed(1)} MB): ${took} ms, longest block ${worst} ms`)
    expect(worst).toBeLessThan(100)
    // The same list again writes nothing.
    const t1 = Date.now()
    await sync.sync(src)
    // eslint-disable-next-line no-console
    console.log(`same list again: ${Date.now() - t1} ms`)
  })
})
