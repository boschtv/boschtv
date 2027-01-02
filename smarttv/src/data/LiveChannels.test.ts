import 'fake-indexeddb/auto'
import { beforeAll, describe, expect, it } from 'vitest'
import { IDBFactory } from 'fake-indexeddb'
import { Country } from '../core/Country'
import { ContentPrefs, TvCountry } from '../core/Taxonomy'
import { Language } from '../core/Language'
import { Texts } from '../ui/Texts'
import { AppDatabase } from './db/AppDatabase'
import { ChannelEntity } from './db/Entities'
import { UserDatabase } from './db/UserDatabase'
import { ChannelVersion, COUNTRY, Category, FIRST_COUNTRY, LiveChannels } from './LiveChannels'
import { MemoryStorage, Prefs } from './Prefs'

beforeAll(() => Texts.init('en'))

let n = 500
const ch = (id: number, name: string, family: string, o: Partial<ChannelEntity> = {}) =>
  ChannelEntity({ id, name, search: name.toLowerCase(), logo: null, groupId: 'g', epgId: null, num: id, sort: id, archive: false, gen: 1, family, ...o })

async function make(channels: ChannelEntity[], display = () => 1920, prefs = new Prefs(new MemoryStorage())) {
  ;(globalThis as { indexedDB: IDBFactory }).indexedDB = new IDBFactory()
  const db = await AppDatabase.create(n++, { saveDelayMs: 0 })
  const user = await UserDatabase.create()
  await db.channels().insertChannels(channels)
  await db.channels().insertGroups([{ id: 'g', name: 'Nederland', sort: 1 }, { id: 'k', name: 'Sport TV+', sort: 2 }])
  return { db, user, live: new LiveChannels(db, user, prefs, display), prefs }
}

describe('LiveChannels.snapshot', () => {
  it('merges the copies of a channel, numbers the Dutch channels as on Dutch television, then category by category', async () => {
    const { live } = await make([
      ch(1, 'RTL 4 HD', '0/rtl4'), ch(2, 'NPO 1 HD', '0/npo1', { logo: 'http://x/npo1.png' }), ch(3, 'NPO 1 4K', '0/npo1'),
      ch(4, 'Ziggo Sport 1', '0/ziggosport1', { groupId: 'k' }), ch(5, 'NPO 2 HD', '0/npo2'), ch(6, 'BBC One', '2/bbcone'), ch(7, 'VRT 1', '1/vrt1'),
    ])
    const snap = await live.snapshot()
    expect(snap.all.map((c) => [c.number, c.name])).toEqual([[1, 'NPO 1'], [2, 'NPO 2'], [3, 'RTL 4'], [4, 'Ziggo Sport 1'], [5, 'BBC One'], [6, 'VRT 1']])
    expect(snap.groups.map((g) => g.name)).toEqual(['Netherlands', 'Belgium', 'Sport'])
    const npo1 = snap.byFamily.get('0/npo1')!
    expect(npo1.copies.map((c) => c.id)).toEqual([2, 3])
    expect(npo1.logo).toBe('http://x/npo1.png')
    expect(npo1.main.id).toBe(2)
    expect(snap.of(3)).toBe(npo1)
    expect(snap.of(99)).toBeNull()
    expect(snap.group(Category.SPORT.id)!.channels.map((c) => c.name)).toEqual(['Ziggo Sport 1', 'BBC One'])
    expect(snap.group('k/NOPE')).toBeNull()
  })

  it('works out the family of a channel from a catalog from before families were kept', async () => {
    const { live } = await make([ch(1, 'NPO 1 HD', ''), ch(2, 'NPO 1 FHD', '')])
    const snap = await live.snapshot()
    expect(snap.all.length).toBe(1)
    expect(snap.all[0]!.copies.length).toBe(2)
  })

  it('leaves the cameras of a race out of the list, keeps them for search, and knows their broadcast', async () => {
    const { live, db } = await make([
      ch(1, 'NPO 1 HD', '0/npo1'), ch(10, 'F1 TV PRO', '/f1tvpro', { groupId: 'f' }),
      ch(11, 'VER VERSTAPPEN RED BULL RACING', '/ver', { groupId: 'f' }), ch(12, 'NOR NORRIS MCLAREN', '/nor', { groupId: 'f' }),
      ch(13, 'LEC LECLERC FERRARI', '/lec', { groupId: 'f' }), ch(14, 'TRACK MAP', '/map', { groupId: 'f' }),
    ])
    await db.channels().insertGroups([{ id: 'f', name: 'Formula 1', sort: 3 }])
    const snap = await live.snapshot()
    expect(snap.listed.map((c) => c.family)).toEqual(['0/npo1', '/f1tvpro'])
    const ver = snap.byFamily.get('/ver')!
    expect(snap.all).toContain(ver)
    expect((await live.broadcastOf(ver))?.family).toBe('/f1tvpro')
    expect(await live.broadcastOf(snap.byFamily.get('/f1tvpro')!)).toBeNull()
    expect(await live.broadcastOf(snap.byFamily.get('0/npo1')!)).toBeNull()
    // Darts on the channel named after Formula 1: no cameras, until a race is on there.
    const pro = snap.byFamily.get('/f1tvpro')!
    expect(await live.cameras(pro)).not.toBeNull()
    expect(await live.cameras(pro, false, null, [], true)).toBeNull()
    expect(await live.cameras(pro, true, null, [], true)).not.toBeNull()
  })

  it('is kept until the catalog changes, and not built twice at once', async () => {
    const { live, db } = await make([ch(1, 'NPO 1 HD', '0/npo1')])
    const [a, b] = await Promise.all([live.snapshot(), live.snapshot()])
    expect(a).toBe(b)
    await db.channels().insertChannels([ch(2, 'RTL 4', '0/rtl4')])
    expect(await live.snapshot()).toBe(a)
    live.invalidate()
    expect((await live.snapshot()).all.length).toBe(2)
  })

  it('has a group per chosen country, in the chosen order, and none for a country of which only sport was chosen', async () => {
    const prefs = new Prefs(new MemoryStorage())
    await prefs.saveContent(new ContentPrefs([Language.PERSIAN], [new TvCountry(Country.IRAN), new TvCountry(Country.NETHERLANDS), new TvCountry(Country.UK, true)]))
    const { live } = await make([ch(1, 'NPO 1', '0/npo1'), ch(2, 'Manoto', 'IR/manoto'), ch(3, 'Sky Sports F1', '2/skysportsf1')], () => 1920, prefs)
    const snap = await live.snapshot()
    expect(snap.groups.filter((it) => it.id.startsWith('k/')).map((it) => [it.id, it.name, it.channels.map((c) => c.main.id)]).slice(0, 2)).toEqual([
      [FIRST_COUNTRY, 'Iran', [2]],
      [COUNTRY + 'NL', 'Netherlands', [1]],
    ])
    expect(snap.group(COUNTRY + 'UK')).toBeNull()
    expect(snap.all).toHaveLength(3)
  })
})

describe('LiveChannels versions', () => {
  const copies = [ch(1, 'NPO 1 HD', '0/npo1'), ch(2, 'NPO 1 4K', '0/npo1'), ch(3, 'NPO 1 FHD', '0/npo1'), ch(4, 'NPO 1 SD', '0/npo1')]

  it('picks the best copy for the screen: Full HD on a Full HD screen, 4K on a 4K one', async () => {
    const hd = await make(copies)
    expect(hd.live.screenTier).toBe(3)
    const ch1 = (await hd.live.snapshot()).all[0]!
    expect(hd.live.playsFirst(ch1).copy.id).toBe(3)
    expect((await hd.live.versions(ch1)).map((v) => v.copy.id)).toEqual([3, 1, 4, 2])
    const uhd = await make(copies, () => 3840)
    expect(uhd.live.screenTier).toBe(5)
    expect(uhd.live.playsFirst((await uhd.live.snapshot()).all[0]!).copy.id).toBe(2)
    expect((await make(copies, () => 1280)).live.screenTier).toBe(2)
  })

  it('offers them best first, with their labels', async () => {
    const { live } = await make(copies)
    const ch1 = (await live.snapshot()).all[0]!
    expect(live.offered(ch1).map((v) => v.label)).toEqual(['4K', 'Full HD', 'HD', 'SD'])
    expect(live.label(ch('9' as unknown as number, 'NPO 1', '0/npo1'))).toBe('Standard')
  })

  it('puts the version chosen before first, found by its label, and keeps the choice per channel name', async () => {
    const { live, user } = await make(copies)
    const ch1 = (await live.snapshot()).all[0]!
    expect(await live.setting('0/npo1')).toBeNull()
    await live.saveSetting('0/npo1', (s) => ({ ...s, version: 'SD' }))
    expect((await live.versions(ch1)).map((v) => v.copy.id)).toEqual([4, 3, 1, 2])
    expect((await user.live().setting('0/npo1'))!.version).toBe('SD')
    expect((await live.setting('0/npo1'))!.updatedAt).toBeGreaterThan(0)
    await live.saveSetting('0/npo1', (s) => ({ ...s, version: 'gone' }))
    expect((await live.versions(ch1)).map((v) => v.copy.id)).toEqual([3, 1, 4, 2])
  })

  const sport = [ch(1, 'Ziggo Sport 2 8K', '0/zs2'), ch(2, 'Ziggo Sport 2 8K', '0/zs2'), ch(3, 'Ziggo Sport 2 4K', '0/zs2'), ch(4, 'Ziggo Sport 2 FHD', '0/zs2')]
  const ids = (list: ChannelVersion[]) => list.map((v) => v.copy.id)

  it('tells two versions with one name apart, and remembers the very one chosen', async () => {
    const { live } = await make(sport, () => 3840)
    const zs2 = (await live.snapshot()).all[0]!
    expect(live.offered(zs2).map((v) => v.label)).toEqual(['8K', '8K (2)', '4K', 'Full HD'])
    await live.choose(zs2, live.offered(zs2)[1]!)
    expect(ids(await live.versions(zs2))).toEqual([2, 1, 3, 4])
    // Still that one once it is called otherwise, as it sends Full HD.
    await live.learned(zs2, (await live.versions(zs2))[0]!, 1080, [])
    expect((await live.versions(zs2))[0]!.copy.id).toBe(2)
  })

  it('goes by what a version sent once it has played, and keeps that', async () => {
    const { live, user, db, prefs } = await make(sport, () => 3840)
    const zs2 = (await live.snapshot()).all[0]!
    const [eight, , four] = await live.versions(zs2)
    expect(await live.learned(zs2, eight!, 1080, [])).toBe(true)
    expect(await live.learned(zs2, eight!, 1080, [])).toBe(false)
    expect(live.offered(zs2).map((v) => v.label)).toEqual(['Full HD', '8K', '4K', 'Full HD (2)'])
    // One that has not played is never tried for its name alone; a sharper one that has played goes first.
    expect(ids(await live.versions(zs2))).toEqual([1, 2, 3, 4])
    await live.learned(zs2, four!, 2160, [])
    expect(ids(await live.versions(zs2))).toEqual([3, 2, 1, 4])
    expect(live.playsFirst(zs2).label).toBe('4K')
    const again = new LiveChannels(db, user, prefs, () => 3840)
    expect(ids(await again.versions(zs2))).toEqual([3, 2, 1, 4])
  })

  it("plays the viewer's language first, and finds the other commentary on the same channel", async () => {
    const { live } = await make(sport, () => 3840)
    const zs2 = (await live.snapshot()).all[0]!
    const [eight, , four, full] = await live.versions(zs2)
    await live.speaks(zs2, eight!, 'en')
    expect(ids(await live.versions(zs2))).toEqual([2, 3, 4, 1])
    await live.speaks(zs2, full!, 'nl')
    await live.learned(zs2, four!, 2160, ['nl', 'en'])
    const list = await live.versions(zs2)
    expect(list[0]!.copy.id).toBe(4)
    expect(ids(ChannelVersion.otherLanguages(list, list[0]!))).toEqual([1])
    expect(ids(ChannelVersion.otherLanguages(list, null)).length).toBe(2)
    await live.speaks(zs2, eight!, null)
    expect((await live.versions(zs2)).find((v) => v.copy.id === 1)!.languages).toEqual([])
    expect(await live.spoken()).toEqual(['nl', 'en'])
  })
})
