import 'fake-indexeddb/auto'
import { beforeAll, describe, expect, it } from 'vitest'
import { IDBFactory } from 'fake-indexeddb'
import { GuideGenre } from '../core/GuideGenre'
import { Texts } from '../ui/Texts'
import { AppDatabase } from './db/AppDatabase'
import { ChannelEntity, ProgrammeEntity } from './db/Entities'
import { UserDatabase } from './db/UserDatabase'
import { LiveChannels } from './LiveChannels'
import { LiveSearch } from './LiveSearch'
import { MemoryStorage, Prefs } from './Prefs'
import { EventState, Sport, SportEvent, Team } from './sport/Model'
import { LiveSport } from './sport/LiveSport'

beforeAll(() => Texts.init('en'))

const has = (q: string, text: string) => LiveSearch.all(LiveSearch.words(q), LiveSearch.fold(text))

describe('LiveSearch', () => {
  it('every word typed is found, in any order, without accents', () => {
    expect(has('ajax psv', 'PSV - Ajax Eredivisie')).toBe(true)
    expect(has('atletico', 'PSV - Atlético Madrid')).toBe(true)
    expect(has('europa', 'FC Ararat-Armenia - N.E.C UEFA Europa League')).toBe(true)
    expect(has('ziggo sport 2', 'Ziggo Sport 2 HD')).toBe(true)
    expect(has('ajax feyenoord', 'PSV - Ajax')).toBe(false)
    // A word is found at the start of a word, not inside one ("az" is not in "Lazio").
    expect(has('az', 'Lazio - Roma')).toBe(false)
    expect(has('az', 'AZ - SK Sturm Graz')).toBe(true)
  })

  it('folds case and accents and splits on anything that is not a letter or a number', () => {
    expect(LiveSearch.fold('Élan ÀÉ')).toBe('elan ae')
    expect(LiveSearch.words('  Pauw & De-Wit, 2026! ')).toEqual(['pauw', 'de', 'wit', '2026'])
    expect(LiveSearch.words('...')).toEqual([])
    // \p{N} is every kind of number, not only the decimal digits: a fraction or a Roman numeral is part of a word.
    expect(LiveSearch.words('Formule ½ finale ⅳ')).toEqual(['formule', '½', 'finale', 'ⅳ'])
    // A longer word may also be found inside a word.
    expect(has('league', 'Europaleague')).toBe(true)
    expect(has('eur', 'Europaleague')).toBe(true)
    expect(has('ropa', 'Europaleague')).toBe(true)
    expect(has('rop', 'Europaleague')).toBe(false)
  })
})

describe('LiveSearch.find', () => {
  let n = 700
  const ch = (id: number, name: string, family: string, o: Partial<ChannelEntity> = {}) =>
    ChannelEntity({ id, name, search: name.toLowerCase(), logo: null, groupId: 'g', epgId: null, num: id, sort: id, archive: false, gen: 1, family, ...o })
  const row = (channelId: number, title: string, start: number, stop: number, o: Partial<ProgrammeEntity> = {}) =>
    ProgrammeEntity({ channelId, start, stop, title, description: null, ...o })
  const HOUR = 3600_000
  const now = Date.UTC(2026, 11, 17, 20, 0)

  async function make(sport: LiveSport | null = null) {
    ;(globalThis as { indexedDB: IDBFactory }).indexedDB = new IDBFactory()
    const db = await AppDatabase.create(n++, { saveDelayMs: 0 })
    const user = await UserDatabase.create()
    await db.channels().insertChannels([
      ch(1, 'NPO 1 HD', '0/npo1'), ch(2, 'Ziggo Sport 1', '0/ziggosport1', { archive: true, archiveDays: 3 }), ch(3, 'Ziggo Sport 2', '0/ziggosport2'), ch(4, 'RTL 4', '0/rtl4', { archive: true }),
    ])
    await db.channels().insertProgrammes([
      row(2, 'PSV - Ajax', now - HOUR, now + HOUR, { subtitle: 'Eredivisie', genres: GuideGenre.SPORT }),
      row(3, 'PSV - Ajax', now + 26 * HOUR, now + 28 * HOUR, { subtitle: 'Eredivisie' }),
      row(2, 'PSV - Ajax', now - 30 * HOUR, now - 28 * HOUR),
      row(2, 'Ajax Magazine', now + 3 * HOUR, now + 4 * HOUR),
      row(4, 'Old Ajax Film', now - 5 * 24 * HOUR, now - 5 * 24 * HOUR + 2 * HOUR),
      row(4, 'Ajax Documentary', now - 20 * HOUR, now - 19 * HOUR),
      row(1, 'Nieuws', now - HOUR, now + HOUR),
      row(1, 'Adult Ajax', now + HOUR, now + 2 * HOUR, { genres: GuideGenre.ADULT }),
    ])
    const live = new LiveChannels(db, user, new Prefs(new MemoryStorage()))
    return { db, search: new LiveSearch(db, live, sport) }
  }

  it('finds channels by name or number, the name that starts with the word first', async () => {
    const { search } = await make()
    expect((await search.find('ziggo', now)).channels.map((c) => c.name)).toEqual(['Ziggo Sport 1', 'Ziggo Sport 2'])
    expect((await search.find('sport 2', now)).channels.map((c) => c.name)).toEqual(['Ziggo Sport 2'])
    // A number dials that channel first (a single digit is too little to search for, as on Android).
    expect((await search.find('04', now)).channels[0]!.number).toBe(4)
    expect((await search.find('2', now)).isEmpty).toBe(true)
    expect((await search.find('x', now)).isEmpty).toBe(true)
    expect((await search.find('  ', now)).isEmpty).toBe(true)
  })

  it('finds what is on now, still to come, and what can be watched again', async () => {
    const { search } = await make()
    const hits = await search.find('ajax', now)
    expect(hits.onNow.map((h) => [h.channel.name, h.airing.title])).toEqual([['Ziggo Sport 1', 'PSV - Ajax']])
    // Each show once, at its next time; nothing for adults.
    expect(hits.later.map((h) => h.airing.title).sort()).toEqual(['Ajax Magazine', 'PSV - Ajax'])
    // Aired within the days the channel keeps (the 2-day default), only on a channel with catch-up.
    expect(hits.again.map((h) => h.airing.title).sort()).toEqual(['Ajax Documentary', 'PSV - Ajax'])
  })

  it('finds Persian, Hebrew, Greek and Russian however the provider spells it', async () => {
    const { db, search } = await make()
    await db.channels().insertChannels([ch(5, 'شبكة ٣', '0/shabake3'), ch(6, 'Первый канал', '0/perviy')])
    await db.channels().insertProgrammes([
      row(5, 'می\u200Cشود فردا', now + HOUR, now + 2 * HOUR),
      row(5, 'אח שלום', now + 2 * HOUR, now + 3 * HOUR),
      row(6, 'ЁЛКИ', now + HOUR, now + 2 * HOUR),
      row(6, 'Ουρανός', now + 2 * HOUR, now + 3 * HOUR),
      row(6, 'Новости', now + 3 * HOUR, now + 4 * HOUR),
    ])
    const later = async (q: string) => (await search.find(q, now)).later.map((h) => h.airing.title)
    expect((await search.find('شبکه 3', now)).channels.map((c) => c.name)).toEqual(['شبكة ٣'])
    expect(await later('میشود')).toEqual(['می\u200Cشود فردا'])
    expect(await later('שלומ')).toEqual(['אח שלום'])
    expect(await later('елки')).toEqual(['ЁЛКИ'])
    expect(await later('ουρανοσ')).toEqual(['Ουρανός'])
    // By the channel's name: everything on it.
    expect((await later('первый')).length).toBe(3)
  })

  it("adds today's matches by their clubs, on every channel that shows them", async () => {
    const team = (name: string, aliases: string[] = []) => new Team(name, name, name.slice(0, 3), name.slice(0, 3).toUpperCase(), aliases, null, null)
    const event = new SportEvent('1', Sport.SOCCER, 'ned.1', 'Keuken Kampioen Divisie', now + 2 * HOUR, now + 4 * HOUR, EventState.PRE, '', team('Jong Ajax', ['Ajax 2']), team('Roda JC'))
    const { db, search: plain } = await make()
    const live = new LiveChannels(db, await UserDatabase.create(), new Prefs(new MemoryStorage()))
    const snap = await live.snapshot()
    const sport = {
      today: async () => [new LiveSport.Match(event, [new LiveSport.Version(snap.byFamily.get('0/ziggosport2')!, null, now + HOUR, now + 3 * HOUR, true)])],
    } as unknown as LiveSport
    const withSport = new LiveSearch(db, live, sport)
    const hits = await withSport.find('roda', now)
    expect(hits.later.map((h) => [h.channel.name, h.airing.title, h.airing.subtitle])).toEqual([['Ziggo Sport 2', 'Jong Ajax - Roda JC', 'Keuken Kampioen Divisie · May show this match']])
    expect(hits.later[0]!.airing.genres).toBe(GuideGenre.SPORT)
    expect((await withSport.find('ajax 2 roda', now)).later.map((h) => h.airing.title)).toEqual(['Jong Ajax - Roda JC'])
    expect((await plain.find('roda', now)).isEmpty).toBe(true)
    const broken = new LiveSearch(db, live, { today: async () => { throw new Error('down') } } as unknown as LiveSport)
    expect((await broken.find('roda', now)).isEmpty).toBe(true)
  })
})
