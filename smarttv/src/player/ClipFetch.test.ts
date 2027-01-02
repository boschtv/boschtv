import { describe, expect, it } from 'vitest'
import { HttpError, type Http, type HttpResponse } from '../kit/http'
import { ClipFetch, ClipTries } from './ClipFetch'
import { ClipSource } from './LiveSession'

const base = 'http://cdn.example/timeshift/x/index.m3u8?token=t'

const minutes = [
  '#EXTM3U',
  '#EXT-X-TARGETDURATION:60',
  '#EXTINF:60.0,',
  'piece_0.ts',
  '#EXTINF:60.0,',
  'piece_1.ts',
  '#EXTINF:60.0,',
  '/other/piece_2.ts',
  '#EXT-X-ENDLIST',
].join('\n')

describe('ClipFetch', () => {
  it('pieces carry their start and resolve against the list', () => {
    const p = ClipFetch.pieces(base, minutes)
    expect(p.length).toBe(3)
    expect(p.map((it) => it.start)).toEqual([0, 60_000, 120_000])
    expect(p[1]!.url).toBe('http://cdn.example/timeshift/x/piece_1.ts')
    expect(p[2]!.url).toBe('http://cdn.example/other/piece_2.ts')
  })

  it('only the pieces around the moment', () => {
    const p = ClipFetch.pieces(base, minutes)
    // A card 49 s into the first minute: 20 s before to 25 s after runs into the second piece.
    expect(ClipFetch.needed(p, 26_000, 76_000).map((it) => it.start)).toEqual([0, 60_000])
    expect(ClipFetch.needed(p, 61_000, 110_000).map((it) => it.start)).toEqual([60_000])
  })

  it('a long piece is cut on whole TS packets', () => {
    const size = 188 * 100_000 // ~18.8 MB for a minute
    const r = ClipFetch.cut(size, 60_000, 30_000, 60_000)
    expect(r.first % 188).toBe(0)
    expect(r.first).toBe(size / 2 - ((size / 2) % 188))
    expect(r.last).toBe(size - 1)
  })

  it('a list of qualities leads to its sharpest one', () => {
    const master = '#EXTM3U\n#EXT-X-STREAM-INF:BANDWIDTH=5000000\nhd/index.m3u8\n#EXT-X-STREAM-INF:BANDWIDTH=1000000\nsd/index.m3u8\n'
    expect(ClipFetch.variant(base, master)).toBe('http://cdn.example/timeshift/x/hd/index.m3u8')
    const last = '#EXTM3U\n#EXT-X-STREAM-INF:AVERAGE-BANDWIDTH=9000000,BANDWIDTH=1000000\nsd/index.m3u8\n#EXT-X-STREAM-INF:BANDWIDTH=5000000\nhd/index.m3u8\n'
    expect(ClipFetch.variant(base, last)).toBe('http://cdn.example/timeshift/x/hd/index.m3u8')
    expect(ClipFetch.variant(base, '#EXTM3U\n#EXT-X-STREAM-INF:\na/index.m3u8\n#EXT-X-STREAM-INF:\nb/index.m3u8\n')).toBe('http://cdn.example/timeshift/x/a/index.m3u8')
    expect(ClipFetch.variant(base, minutes)).toBeNull()
  })

  it('a duration without a number counts as no length, an odd line as no piece', () => {
    const p = ClipFetch.pieces(base, '#EXTINF:abc,\na.ts\n\n#EXTINF:2.5,\nmailto:x\nb.ts\n')
    expect(p.map((it) => [it.url.slice(-4), it.start, it.length])).toEqual([
      ['a.ts', 0, 0],
      ['b.ts', 2500, 2500],
    ])
  })
})

const src = (copy: number): ClipSource => new ClipSource(copy, 'http://p/' + copy, 0, 45_000)

describe('ClipTries', () => {
  it('a copy without its catch-up gives way to the next copy', async () => {
    const asked: number[] = []
    const tries = new ClipTries()
    expect(await tries.first([src(1), src(2)], async (s) => (asked.push(s.copy), s.copy === 2))).toBe(true)
    expect(asked).toEqual([1, 2])
    // The next moment on the same channel does not ask the missing copy again.
    asked.length = 0
    expect(await tries.first([src(1), src(2)], async (s) => (asked.push(s.copy), s.copy === 2))).toBe(true)
    expect(asked).toEqual([2])
    expect(tries.misses).toBe(1)
  })

  it('after three misses the provider is not asked again', async () => {
    let asked = 0
    const tries = new ClipTries()
    expect(await tries.first([src(1), src(2)], async () => (asked++, false))).toBe(false)
    expect(await tries.first([src(3), src(4)], async () => (asked++, false))).toBe(false)
    expect(await tries.first([src(5)], async () => (asked++, true))).toBe(false)
    expect(asked).toBe(3)
  })
})

/** A catch-up server like a real provider's: every piece whole, a list of three minutes. */
function server(lists: Record<string, string> = {}) {
  const asked: string[] = []
  const http = {
    async get(url: string): Promise<HttpResponse> {
      const path = new URL(url).pathname
      asked.push('GET ' + path)
      if (path.endsWith('.m3u8')) {
        const body = lists[path] ?? '#EXTM3U\n#EXTINF:60.0,\np0.ts\n#EXTINF:60.0,\np1.ts\n#EXTINF:60.0,\np2.ts\n'
        if (body === '404') throw new HttpError(404, url)
        return { status: 200, url, address: url, header: () => null, text: async () => body, json: async () => null, bytes: async () => new Uint8Array(0), stream: async () => {}, close: () => asked.push('close ' + path) }
      }
      if (path.indexOf('missing') >= 0) throw new HttpError(404, url)
      return { status: 200, url, address: url, header: () => null, text: async () => '', json: async () => null, bytes: async () => new Uint8Array(0), stream: async () => {}, close: () => asked.push('close ' + path) }
    },
  } as unknown as Http
  return { http, asked }
}

/** Like [server], but a list asked at one address is answered from another (a provider redirecting catch-up). */
function redirecting(from: string, to: string, list: string) {
  const asked: string[] = []
  const http = {
    async get(url: string): Promise<HttpResponse> {
      asked.push(url)
      const there = url === from
      return {
        status: 200, url, address: there ? to : url, header: () => null, text: async () => (url.endsWith('.m3u8') ? list : ''),
        json: async () => null, bytes: async () => new Uint8Array(0), stream: async () => {}, close: () => {},
      }
    },
  } as unknown as Http
  return { http, asked }
}

describe('ClipFetch.resolve', () => {
  it('names the pieces against the address the list came from after a redirect', async () => {
    const s = redirecting('http://cdn.example/t/list.m3u8', 'http://edge7.example/k/list.m3u8', '#EXTINF:60.0,\np0.ts\n#EXTINF:60.0,\np1.ts\n')
    const play = await ClipFetch.resolve(s.http, 'http://cdn.example/t/list.m3u8', 10_000, 20_000)
    expect(play?.url).toBe('http://cdn.example/t/list.m3u8')
    expect(s.asked).toEqual(['http://cdn.example/t/list.m3u8', 'http://edge7.example/k/p0.ts'])
  })

  it('follows a list of qualities against the address the master came from', async () => {
    const s = redirecting('http://cdn.example/t/list.m3u8', 'http://edge7.example/k/list.m3u8', '#EXT-X-STREAM-INF:BANDWIDTH=1\nhd/index.m3u8\n')
    await ClipFetch.resolve(s.http, 'http://cdn.example/t/list.m3u8', 10_000, 20_000)
    expect(s.asked[1]).toBe('http://edge7.example/k/hd/index.m3u8')
  })

  it('names the window around the moment and asks the provider for one piece only', async () => {
    const s = server()
    // A card 49 s into the first minute: 29 s..74 s, with the margins 26 s..76 s.
    const play = await ClipFetch.resolve(s.http, 'http://cdn.example/timeshift/list.m3u8', 29_000, 74_000)
    expect(play).toEqual({ url: 'http://cdn.example/timeshift/list.m3u8', from: 26_000, to: 76_000 })
    expect(s.asked).toEqual(['GET /timeshift/list.m3u8', 'GET /timeshift/p0.ts', 'close /timeshift/p0.ts'])
  })

  it('never starts before the list and never ends after its last piece', async () => {
    const s = server()
    const play = await ClipFetch.resolve(s.http, 'http://cdn.example/t/list.m3u8', 1_000, 179_000)
    expect(play).toEqual({ url: 'http://cdn.example/t/list.m3u8', from: 0, to: 180_000 })
  })

  it('follows a list of qualities to its first one, twice at most', async () => {
    const master = '#EXTM3U\n#EXT-X-STREAM-INF:BANDWIDTH=1\nhd/index.m3u8\n'
    const s = server({ '/t/list.m3u8': master })
    const play = await ClipFetch.resolve(s.http, 'http://cdn.example/t/list.m3u8', 10_000, 20_000)
    expect(play?.url).toBe('http://cdn.example/t/hd/index.m3u8')
    const loop = server({ '/t/list.m3u8': '#EXT-X-STREAM-INF:B=1\nlist.m3u8\n' })
    expect(await ClipFetch.resolve(loop.http, 'http://cdn.example/t/list.m3u8', 10_000, 20_000)).toBeNull()
    expect(loop.asked.filter((it) => it.indexOf('.m3u8') >= 0).length).toBe(3)
  })

  it('gives nothing when the provider has nothing usable', async () => {
    expect(await ClipFetch.resolve(server({ '/t/list.m3u8': '404' }).http, 'http://cdn.example/t/list.m3u8', 0, 10_000)).toBeNull()
    // The moment lies past the end of the list.
    expect(await ClipFetch.resolve(server().http, 'http://cdn.example/t/list.m3u8', 400_000, 440_000)).toBeNull()
    // The first piece around the moment is not there.
    const gone = server({ '/t/list.m3u8': '#EXTINF:60.0,\nmissing.ts\n' })
    expect(await ClipFetch.resolve(gone.http, 'http://cdn.example/t/list.m3u8', 10_000, 20_000)).toBeNull()
    expect(await ClipFetch.resolve(server().http, 'not an address', 0, 1)).toBeNull()
  })
})
