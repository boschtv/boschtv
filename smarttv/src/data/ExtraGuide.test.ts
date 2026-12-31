import { gzipSync, strToU8 } from 'fflate'
import { afterEach, describe, expect, it } from 'vitest'
import { Language } from '../core/Language'
import { ContentPrefs, TvCountry } from '../core/Taxonomy'
import { Http } from '../kit/http'
import { ExtraGuide, Guide, gunzipText, libraryGunzip, setGunzip } from './ExtraGuide'
import { MemoryKeyValue } from './KeyValue'
import { Country } from '../core/Country'

afterEach(() => setGunzip(null))

/** A guide file as the server sends it: XMLTV, gzipped. Long enough to come out in more than one piece. */
function guide(programmes: number): { xml: string; gz: Uint8Array } {
  let xml = '<?xml version="1.0" encoding="UTF-8"?><tv>'
  for (let i = 0; i < programmes; i++) xml += `<programme start="2026121720${i % 60 < 10 ? '0' : ''}${i % 60}00 +0000" channel="een.be"><title>Het Journaal ${i} é€</title></programme>`
  xml += '</tv>'
  return { xml, gz: gzipSync(strToU8(xml)) }
}

async function all(pieces: AsyncIterable<string>): Promise<{ text: string; count: number }> {
  let text = ''
  let count = 0
  for await (const piece of pieces) {
    text += piece
    count++
  }
  return { text, count }
}

describe('unpacking the guide file', () => {
  it('the library gives the same text as the file held, in pieces, for a TV without its own gunzip', async () => {
    const { xml, gz } = guide(4000)
    let pieces = 0
    let text = ''
    const decoder = new TextDecoder('utf-8')
    // Small slices, so the test sees more than one piece and a character cut in two between them.
    for await (const piece of libraryGunzip(gz, 512)) {
      pieces++
      text += decoder.decode(piece, { stream: true })
    }
    text += decoder.decode()
    expect(text).toBe(xml)
    expect(pieces).toBeGreaterThan(3)
  })

  it('an empty packed file gives no text', async () => {
    expect((await all(gunzipText(gzipSync(new Uint8Array(0))))).text).toBe('')
  })

  it('a file that is not gzip is an error, not silence', async () => {
    setGunzip((bytes) => libraryGunzip(bytes))
    await expect(all(gunzipText(strToU8('<tv></tv> this is not gzip at all')))).rejects.toThrow()
  })

  it('uses whatever way is plugged in', async () => {
    setGunzip(async function* () {
      yield strToU8('<tv>')
      yield strToU8('</tv>')
    })
    expect(await all(gunzipText(new Uint8Array(3)))).toEqual({ text: '<tv></tv>', count: 2 })
  })
})

describe('ExtraGuide', () => {
  it('picks the files for the viewer: one per chosen country, in their order', () => {
    const guides = new ExtraGuide(new Http(), new MemoryKeyValue())
    const dutch = new ContentPrefs([Language.DUTCH], [new TvCountry(Country.NETHERLANDS), new TvCountry(Country.BELGIUM), new TvCountry(Country.UK)])
    expect(guides.files(dutch).map((f) => f.code)).toEqual(['NL1', 'BE2', 'UK1'])
    expect(new Guide('NL1', Country.NETHERLANDS).url).toBe('https://epgshare01.online/epgshare01/epg_ripper_NL1.xml.gz')
  })

  it('downloads the file as bytes, keeps it, and does not ask again within six hours', async () => {
    const { gz } = guide(50)
    const asked: Array<{ url: string; since: string | null }> = []
    const http = new Http({
      rewrite: (u) => u,
      transport: 'fetch',
    })
    const real = globalThis.fetch
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const headers = new Headers(init?.headers)
      asked.push({ url: String(input), since: headers.get('If-Modified-Since') })
      // A copy: its buffer holds exactly the file.
      return new Response(gz.slice().buffer as ArrayBuffer, { status: 200, headers: { 'Content-Type': 'application/octet-stream' } })
    }) as typeof fetch
    try {
      const store = new MemoryKeyValue()
      const guides = new ExtraGuide(http, store)
      const file = await guides.fetch(new Guide('NL1', Country.NETHERLANDS))
      expect(file).not.toBeNull()
      expect(Array.from(file!.bytes)).toEqual(Array.from(gz))
      expect(asked).toEqual([{ url: 'https://epgshare01.online/epgshare01/epg_ripper_NL1.xml.gz', since: null }])
      // The copy kept here is fresh: no second request.
      const again = await guides.fetch(new Guide('NL1', Country.NETHERLANDS))
      expect(Array.from(again!.bytes)).toEqual(Array.from(gz))
      expect(asked.length).toBe(1)
      // And what was kept unpacks to the guide.
      expect((await all(gunzipText(again!.bytes))).text).toContain('Het Journaal 49')
    } finally {
      globalThis.fetch = real
    }
  })
})

describe('when a country is due', () => {
  const now = 1_800_000_000_000
  const HOUR = 3600_000

  it('every six hours, and at once when it was never read', () => {
    expect(ExtraGuide.due(0, false, now)).toBe(true)
    expect(ExtraGuide.due(now - 6 * HOUR, false, now)).toBe(true)
    expect(ExtraGuide.due(now - HOUR, false, now)).toBe(false)
  })

  it('at once when it was read and the guide is gone, but not when it failed or was cut short just now', () => {
    expect(ExtraGuide.due(now - HOUR, true, now)).toBe(true)
    expect(ExtraGuide.due(now - 5 * HOUR, true, now)).toBe(false)
    expect(ExtraGuide.due(now - 6 * HOUR + 10 * 60_000, true, now)).toBe(false)
  })
})
