import 'fake-indexeddb/auto'
import { gzipSync } from 'node:zlib'
import { beforeAll, describe, expect, it } from 'vitest'
import { ContentPrefs, TvCountry } from '../core/Taxonomy'
import { Language } from '../core/Language'
import { Country } from '../core/Country'
import { JsonObj } from '../core/Json'
import { HttpError, type Http } from '../kit/http'
import { Texts } from '../ui/Texts'
import { AppDatabase } from './db/AppDatabase'
import { ChannelEntity, ProgrammeEntity } from './db/Entities'
import { Epg } from './Epg'
import { ExtraGuide, httpDate } from './ExtraGuide'
import { MemoryKeyValue } from './KeyValue'
import { MemoryStorage, Prefs } from './Prefs'
import { Watching } from './Watching'
import { Source, type XtreamClient } from './xtream/Xtream'

beforeAll(() => Texts.init('en'))

let n = 100
const HOUR = 3600_000
const stamp = (ms: number): string => new Date(ms).toISOString().replace(/[-:T]/g, '').slice(0, 14) + ' +0000'
const ch = (id: number, name: string, o: Partial<ChannelEntity> = {}) =>
  ChannelEntity({ id, name, search: name.toLowerCase(), logo: null, groupId: 'g', epgId: null, num: id, sort: id, archive: false, gen: 1, ...o })

/** A fake provider: the XMLTV file in [pieces] pieces, and per-channel tables by stream id. */
function fakeClient(xml: string, tables: Record<string, unknown> = {}, pieces = 3): XtreamClient & { calls: string[] } {
  const asked: string[] = []
  return {
    calls: asked,
    async xmltv<T>(_src: Source, block: (read: (onChunk: (text: string) => void | Promise<void>) => Promise<void>) => Promise<T>): Promise<T> {
      asked.push('xmltv')
      const size = Math.ceil(xml.length / pieces)
      return block(async (onChunk) => {
        for (let i = 0; i < xml.length; i += size) await onChunk(xml.slice(i, i + size))
      })
    },
    async obj(_src: Source, action: string, extra: ReadonlyArray<readonly [string, string]> = []): Promise<JsonObj | null> {
      asked.push(action + ':' + extra.map((e) => e[1]).join(','))
      const t = tables[extra[0]?.[1] ?? '']
      return t === undefined ? null : new JsonObj(t as Record<string, unknown>)
    },
  } as unknown as XtreamClient & { calls: string[] }
}

async function setup(channels: ChannelEntity[], client: XtreamClient, extra: ExtraGuide | null = null) {
  const db = await AppDatabase.create(n++, { saveDelayMs: 0 })
  await db.channels().insertChannels(channels)
  const prefs = new Prefs(new MemoryStorage())
  await prefs.saveSource(new Source('http://p.example', 'u', 'p'))
  return { db, prefs, epg: new Epg(db, client, prefs, extra) }
}

const programme = (channel: string, start: number, stop: number, title: string, extra = '') =>
  `<programme start="${stamp(start)}" stop="${stamp(stop)}" channel="${channel}"><title>${title}</title>${extra}</programme>`

describe('Epg.fillAll', () => {
  it('stores each programme once per channel, on its first copy, inside the window, and clears old listings', async () => {
    const now = Date.now()
    const xml = `<tv><channel id="NPO.1.nl"><display-name>NPO 1</display-name></channel>` +
      programme('NPO.1.nl', now - 3 * HOUR, now - 2 * HOUR, 'Aired long ago') +
      programme('NPO.1.nl', now, now + HOUR, 'Journaal', '<category>Nieuws</category>') +
      programme('NPO.1.nl', now + 40 * HOUR, now + 41 * HOUR, 'Too far ahead') +
      programme('other', now, now + HOUR, 'Not ours') + '</tv>'
    const client = fakeClient(xml)
    const { db, epg } = await setup([
      ch(1, 'NPO 1 HD', { epgId: 'NPO.1.nl', family: '0/npo1' }), ch(2, 'NPO 1 4K', { family: '0/npo1' }), ch(3, 'RTL 4', { family: '0/rtl4' }),
    ], client)
    await db.channels().insertProgrammes([{ channelId: 1, start: now + 5 * HOUR, stop: now + 6 * HOUR, title: 'Old schedule', description: null, subtitle: null, categories: null, genres: 0, episode: null, image: null, year: null, source: 0 }])
    expect(await epg.fillAll()).toBe(1)
    expect((await db.channels().programmes(1, 0, 10)).map((p) => p.title)).toEqual(['Journaal'])
    expect(await db.channels().programmes(2, 0, 10)).toEqual([])
    expect(await db.channels().programmes(3, 0, 10)).toEqual([])
  })

  it('takes the guide from whichever copy has it, and keeps what aired when any copy has an archive', async () => {
    const now = Date.now()
    const xml = '<tv>' + programme('npo1', now - 5 * HOUR, now - 4 * HOUR, 'Aired') + programme('npo1', now, now + HOUR, 'Journaal') + '</tv>'
    const { db, epg } = await setup([
      ch(1, 'NPO 1 4K', { family: '0/npo1' }), ch(2, 'NPO 1 HD', { epgId: 'npo1', family: '0/npo1' }), ch(3, 'NPO 1', { epgId: 'NPO1', family: '0/npo1', archive: true }),
    ], fakeClient(xml))
    // From a version that kept the guide on every copy, with a time that has changed since.
    const old = (channelId: number) => ProgrammeEntity({ channelId, start: now + 2 * HOUR, stop: now + 3 * HOUR, title: 'Old', description: null })
    await db.channels().insertProgrammes([old(1), old(2), old(3)])
    expect(await epg.fillAll()).toBe(2)
    expect((await db.channels().programmes(1, 0, 10)).map((p) => p.title)).toEqual(['Aired', 'Journaal'])
    expect(db.programmeTable.channels()).toEqual([1])
  })

  it('keeps channels without a family apart', async () => {
    const now = Date.now()
    const { db, epg } = await setup([ch(1, 'A', { epgId: 'a' }), ch(2, 'A HD', { epgId: 'a' })], fakeClient('<tv>' + programme('a', now, now + HOUR, 'Show') + '</tv>'))
    expect(await epg.fillAll()).toBe(2)
    expect(db.programmeTable.channels()).toEqual([1, 2])
  })

  it('keeps what aired on a channel with an archive, and leaves channels the free guide covers alone', async () => {
    const now = Date.now()
    const xml = '<tv>' + programme('a', now - 5 * HOUR, now - 4 * HOUR, 'Aired A') + programme('b', now - 5 * HOUR, now - 4 * HOUR, 'Aired B') +
      programme('c', now, now + HOUR, 'Provider C') + '</tv>'
    const { db, epg } = await setup([ch(1, 'A', { epgId: 'a', archive: true }), ch(2, 'B', { epgId: 'b' }), ch(3, 'C', { epgId: 'c' })], fakeClient(xml))
    await db.channels().insertProgrammes([{ channelId: 3, start: now, stop: now + 20 * HOUR, title: 'Free C', description: null, subtitle: null, categories: null, genres: 0, episode: null, image: null, year: null, source: 1 }])
    expect(await epg.fillAll()).toBe(1)
    expect((await db.channels().programmes(1, 0, 10)).map((p) => p.title)).toEqual(['Aired A'])
    expect(await db.channels().programmes(2, 0, 10)).toEqual([])
    expect((await db.channels().programmes(3, 0, 10)).map((p) => p.title)).toEqual(['Free C'])
  })

  it('stores nothing without a source or without guide ids, and stops when something starts playing', async () => {
    // Whole seconds: the guide file's times have no smaller unit, so half a second could round to nothing.
    const now = Date.now()
    const many = '<tv>' + Array.from({ length: 600 }, (_, i) => programme('a', now + i * 1000, now + i * 1000 + 1000, 'P' + i)).join('') + '</tv>'
    const { epg: none } = await setup([ch(1, 'A')], fakeClient(many))
    expect(await none.fillAll()).toBe(0)
    const { epg } = await setup([ch(1, 'A', { epgId: 'a' })], fakeClient(many))
    Watching.started()
    try {
      expect(await epg.fillAll(false)).toBeGreaterThan(0)
      await expect(epg.fillAll(true)).rejects.toBeInstanceOf(Watching.Started)
    } finally {
      Watching.stopped()
    }
  })
})

const b64 = (s: string): string => Buffer.from(s, 'utf8').toString('base64')

describe('Epg.upcoming', () => {

  it('asks the provider for the channel, reads base64 and plain text, and does not ask again within half an hour', async () => {
    const now = Date.now()
    const table = { epg_listings: [
      { start_timestamp: String(Math.floor((now - 600_000) / 1000)), stop_timestamp: String(Math.floor((now + 600_000) / 1000)), title: b64('Nieuws ☀'), description: b64('Het nieuws.') },
      { start_timestamp: String(Math.floor((now + 600_000) / 1000)), stop_timestamp: String(Math.floor((now + 4 * HOUR) / 1000)), title: 'Plain title', description: '' },
      { start_timestamp: 'x', stop_timestamp: '1', title: 'Broken' },
    ] }
    const client = fakeClient('', { 7: table })
    const { epg } = await setup([ch(7, 'Seven', { epgId: 'seven' })], client)
    const list = await epg.upcoming(ch(7, 'Seven', { epgId: 'seven' }), 12, now)
    expect(list.map((p) => [p.title, p.description])).toEqual([['Nieuws ☀', 'Het nieuws.'], ['Plain title', null]])
    await epg.upcoming(ch(7, 'Seven', { epgId: 'seven' }), 12, now)
    expect(client.calls.filter((a) => a.startsWith('get_simple_data_table'))).toHaveLength(1)
  })

  it('borrows the guide from the copy of the channel that has one', async () => {
    const now = Date.now()
    const table = { epg_listings: [{ start_timestamp: String(Math.floor(now / 1000)), stop_timestamp: String(Math.floor((now + 4 * HOUR) / 1000)), title: b64('Film'), description: '' }] }
    const client = fakeClient('', { 1: table })
    const hd = ch(1, 'NPO 2 HD', { epgId: 'npo2', search: 'npo 2 hd', family: '0/npo2' })
    const uhd = ch(2, 'NPO 2 4K', { search: 'npo 2 4k', family: '0/npo2' })
    const { epg } = await setup([hd, uhd], client)
    expect((await epg.upcoming(uhd, 12, now)).map((p) => p.title)).toEqual(['Film'])
    expect(client.calls).toEqual(['get_simple_data_table:1'])
  })

  const film = (now: number) => ({ epg_listings: [{ start_timestamp: String(Math.floor(now / 1000)), stop_timestamp: String(Math.floor((now + 4 * HOUR) / 1000)), title: b64('Film'), description: '' }] })

  it('asks the next copy when the first has no listings, and stores them once, on the first copy', async () => {
    const now = Date.now()
    const client = fakeClient('', { 1: { epg_listings: [] }, 3: film(now) })
    const copies = [ch(1, 'NPO 2 4K', { epgId: 'npo2.uhd', family: '0/npo2' }), ch(2, 'NPO 2 FHD', { epgId: 'NPO2.UHD', family: '0/npo2' }), ch(3, 'NPO 2 HD', { epgId: 'npo2', family: '0/npo2' })]
    const { db, epg } = await setup(copies, client)
    expect((await epg.upcoming(copies[0], 12, now)).map((p) => p.title)).toEqual(['Film'])
    // The second copy has the guide id that was asked for already.
    expect(client.calls).toEqual(['get_simple_data_table:1', 'get_simple_data_table:3'])
    expect(db.programmeTable.channels()).toEqual([1])
    // Another copy reads the same listings, without asking.
    expect((await epg.upcoming(copies[2], 12, now)).map((p) => p.title)).toEqual(['Film'])
    expect(client.calls).toHaveLength(2)
  })

  it('goes on to the next copy when asking for one fails', async () => {
    const now = Date.now()
    const client = fakeClient('', { 2: film(now) })
    const obj = client.obj.bind(client)
    client.obj = async (src, action, extra) => {
      const answer = await obj(src, action, extra)
      if (extra?.[0]?.[1] === '1') throw new Error('timed out')
      return answer
    }
    const copies = [ch(1, 'X 4K', { epgId: 'x4', family: '0/x' }), ch(2, 'X HD', { epgId: 'x', family: '0/x' })]
    const { epg } = await setup(copies, client)
    expect((await epg.upcoming(copies[0], 12, now)).map((p) => p.title)).toEqual(['Film'])
  })

  it('without a guide id on any copy: a channel of the same name, else its own listings', async () => {
    const now = Date.now()
    const client = fakeClient('', { 3: film(now), 4: film(now) })
    const uhd = ch(1, 'NPO 2 4K', { family: '0/npo2' })
    const alone = ch(4, 'Zeta', { family: '0/zeta' })
    const { db, epg } = await setup([uhd, ch(2, 'NPO 2 HD', { family: '1/npo2' }), ch(3, 'NPO 2', { epgId: 'npo2', family: '1/npo2' }), alone], client)
    expect((await epg.upcoming(uhd, 12, now)).map((p) => [p.channelId, p.title])).toEqual([[2, 'Film']])
    expect((await epg.upcoming(alone, 12, now)).map((p) => [p.channelId, p.title])).toEqual([[4, 'Film']])
    expect(client.calls).toEqual(['get_simple_data_table:3', 'get_simple_data_table:4'])
    expect(db.programmeTable.channels()).toEqual([2, 4])
  })
})

describe('Epg.search', () => {
  it('needs three letters and shows each programme once, not per copy', async () => {
    const now = Date.now()
    const { db, epg } = await setup([ch(1, 'A HD', { family: '0/a' }), ch(2, 'A 4K', { family: '0/a' })], fakeClient(''))
    const row = (channelId: number, title: string) => ({ channelId, start: now + HOUR, stop: now + 2 * HOUR, title, description: null, subtitle: null, categories: null, genres: 0, episode: null, image: null, year: null, source: 0 })
    await db.channels().insertProgrammes([row(1, 'Formula 1 Race'), row(2, 'FORMULA 1 race')])
    expect(await epg.search('fo')).toEqual([])
    expect((await epg.search('formula')).length).toBe(1)
  })
})

describe('Epg.fillExtra (the free guide)', () => {
  const guideXml = (now: number) => '<tv><channel id="NPO.1.nl"><display-name>NPO 1</display-name></channel>' +
    '<channel id="ESPN.nl"><display-name>ESPN</display-name></channel><channel id="Nope.nl"><display-name>Nope</display-name></channel>' +
    programme('NPO.1.nl', now, now + HOUR, 'Free NPO', '<category>Film</category><icon src="https://x/p.jpg"/>') +
    programme('ESPN.nl', now, now + HOUR, 'Free ESPN') + programme('Nope.nl', now, now + HOUR, 'Unknown') + '</tv>'

  function guideOver(bytes: Uint8Array | null, store = new MemoryKeyValue()) {
    const http = {
      async get() {
        if (bytes === null) throw new HttpError(500, 'x')
        return { bytes: async () => bytes, close() {} }
      },
    } as unknown as Http
    return new ExtraGuide(http, store)
  }

  it('lays the free listings over the channels it knows by name, also with a missing number', async () => {
    const now = Date.now()
    const gz = new Uint8Array(gzipSync(Buffer.from(guideXml(now))))
    const { db, epg } = await setup([
      ch(1, 'NPO 1 HD', { family: '0/npo1' }), ch(2, 'NPO 1 4K', { family: '0/npo1' }), ch(3, 'ESPN 1', { family: '0/espn1' }),
    ], fakeClient(''), guideOver(gz))
    expect(await epg.fillExtra(new ContentPrefs([Language.DUTCH, Language.ENGLISH], [new TvCountry(Country.NETHERLANDS)]))).toBe(2)
    const p1 = await db.channels().programmes(1, 0, 10)
    expect(p1.map((p) => [p.title, p.source, p.image, p.genres !== 0])).toEqual([['Free NPO', 1, 'https://x/p.jpg', true]])
    expect(await db.channels().programmes(2, 0, 10)).toEqual([])
    expect((await db.channels().programmes(3, 0, 10)).map((p) => p.title)).toEqual(['Free ESPN'])
  })

  it('counts each country by itself: one that does not come in is asked again, the others are not', async () => {
    const now = Date.now()
    const gz = new Uint8Array(gzipSync(Buffer.from(guideXml(now))))
    let down = 'BE2'
    const asked: string[] = []
    const http = {
      async get(url: string) {
        asked.push(url.slice(-10, -7))
        if (url.indexOf(down) >= 0) throw new HttpError(500, 'x')
        return { bytes: async () => gz, close() {} }
      },
    } as unknown as Http
    const { epg } = await setup([ch(1, 'NPO 1', { family: '0/npo1' }), ch(2, 'NPO 1', { family: '1/npo1' }), ch(3, 'NPO 1', { family: '2/npo1' })],
      fakeClient(''), new ExtraGuide(http, new MemoryKeyValue()))
    const content = new ContentPrefs([Language.DUTCH], [Country.NETHERLANDS, Country.BELGIUM, Country.UK].map((c) => new TvCountry(c)))
    const whole = new Map<string, boolean>()
    const read = () => epg.fillExtra(content, false, (code) => whole.get(code) !== true, async (code) => void whole.set(code, false), async (code, ok) => void whole.set(code, ok))
    await read()
    expect(Array.from(whole)).toEqual([['NL1', true], ['BE2', false], ['UK1', true]])
    down = 'none'
    asked.length = 0
    await read()
    expect(asked).toEqual(['BE2'])
    expect(whole.get('BE2')).toBe(true)
  })

  it('knows which countries have lost their listings, also when another still has its own', async () => {
    const gz = new Uint8Array(gzipSync(Buffer.from(guideXml(Date.now()))))
    const { db, epg } = await setup([ch(1, 'NPO 1', { family: '0/npo1' }), ch(2, 'NPO 1', { family: '1/npo1' })], fakeClient(''), guideOver(gz))
    const content = new ContentPrefs([Language.DUTCH], [Country.NETHERLANDS, Country.BELGIUM].map((c) => new TvCountry(c)))
    const without = async () => Array.from(await epg.withoutExtra(content))
    expect(await without()).toEqual(['NL1', 'BE2'])
    await epg.fillExtra(content)
    expect(await without()).toEqual([])
    await db.channels().clearProgrammesAfter([1], 0)
    expect(await without()).toEqual(['NL1'])
  })

  it('does nothing without a free guide, and survives a file that cannot be had or read', async () => {
    const content = new ContentPrefs([Language.DUTCH, Language.ENGLISH], [new TvCountry(Country.NETHERLANDS)])
    const { epg: none } = await setup([ch(1, 'A')], fakeClient(''), null)
    expect(await none.fillExtra(content)).toBe(0)
    const { epg: down } = await setup([ch(1, 'A')], fakeClient(''), guideOver(null))
    expect(await down.fillExtra(content)).toBe(0)
    const { epg: broken } = await setup([ch(1, 'A')], fakeClient(''), guideOver(new Uint8Array([1, 2, 3])))
    expect(await broken.fillExtra(content)).toBe(0)
  })
})

describe('ExtraGuide', () => {
  it('names the files for the viewer', () => {
    const g = new ExtraGuide({} as Http, new MemoryKeyValue())
    const codes = (...tv: TvCountry[]) => g.files(new ContentPrefs([Language.DUTCH], tv)).map((f) => [f.code, f.country])
    const tv = (c: Country, sport = false) => new TvCountry(c, sport)
    expect(codes(tv(Country.NETHERLANDS), tv(Country.BELGIUM))).toEqual([['NL1', Country.NETHERLANDS], ['BE2', Country.BELGIUM]])
    expect(codes(tv(Country.BELGIUM), tv(Country.NETHERLANDS), tv(Country.UK, true))).toEqual([['BE2', Country.BELGIUM], ['NL1', Country.NETHERLANDS], ['UK1', Country.UK]])
    expect(codes(tv(Country.ARAB_WORLD))).toEqual([])
    expect(g.files(new ContentPrefs())[0]!.url).toBe('https://epgshare01.online/epgshare01/epg_ripper_NL1.xml.gz')
  })

  it('keeps a file for six hours, then asks with If-Modified-Since and keeps the copy on 304 or on failure', async () => {
    const store = new MemoryKeyValue()
    const calls: Array<Record<string, string> | undefined> = []
    let mode: 'ok' | '304' | 'down' = 'ok'
    const http = {
      async get(_url: string, opts?: { headers?: Record<string, string> }) {
        calls.push(opts?.headers)
        if (mode === '304') throw new HttpError(304, 'x')
        if (mode === 'down') throw new HttpError(503, 'x')
        return { bytes: async () => new Uint8Array([9]), close() {} }
      },
    } as unknown as Http
    const g = new ExtraGuide(http, store)
    const country = g.files(new ContentPrefs())[0]!
    const first = (await g.fetch(country))!
    expect(Array.from(first.bytes)).toEqual([9])
    await g.fetch(country)
    expect(calls.length).toBe(1)
    // Older than six hours: asked again, with the date of the copy kept.
    await store.set('extraguide.NL1', { bytes: first.bytes, checkedAt: Date.now() - 7 * HOUR })
    mode = '304'
    const again = (await g.fetch(country))!
    expect(calls[1]).toEqual({ 'If-Modified-Since': httpDate(Date.now() - 7 * HOUR) })
    expect(Date.now() - again.checkedAt).toBeLessThan(1000)
    await store.set('extraguide.NL1', { bytes: first.bytes, checkedAt: Date.now() - 7 * HOUR })
    mode = 'down'
    expect(Array.from((await g.fetch(country))!.bytes)).toEqual([9])
    await store.remove('extraguide.NL1')
    expect(await g.fetch(country)).toBeNull()
  })

  it('writes the date as HTTP wants it', () => {
    expect(httpDate(Date.UTC(2026, 11, 7, 5, 4, 3))).toBe('Mon, 07 Dec 2026 05:04:03 GMT')
  })
})
