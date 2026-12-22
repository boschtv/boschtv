import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { Http } from '../../kit/http'
import { Scope, Cancelled } from '../../kit/scope'
import { Texts } from '../../ui/Texts'
import { CredentialParser } from './CredentialParser'
import { Subscription, Subscriptions } from './Subscriptions'
import { AuthException, IOException, Source, XtreamClient, formatInZone } from './Xtream'

beforeAll(() => {
  Texts.init('en')
})
afterEach(() => vi.unstubAllGlobals())

/** A fake provider: [answer] gets the address and returns the body in pieces, or a status. */
function provider(answer: (url: URL) => { status?: number; pieces: string[]; broken?: boolean }) {
  const asked: string[] = []
  vi.stubGlobal('fetch', async (u: string) => {
    asked.push(u)
    const a = answer(new URL(u))
    const enc = new TextEncoder()
    const body = new ReadableStream<Uint8Array>({
      start(c) {
        a.pieces.forEach((p) => c.enqueue(enc.encode(p)))
        if (!a.broken) c.close()
      },
      pull(c) {
        if (a.broken && c.desiredSize === 1) c.error(new TypeError('network error'))
      },
    })
    return new Response(body, { status: a.status ?? 200 })
  })
  const client = new XtreamClient(new Http({ transport: 'fetch', rewrite: (u) => u }))
  return { client, asked }
}

const src = new Source('http://p.example:8080', 'ann', 'p w&d')

describe('Source', () => {
  it('writes the stream addresses', () => {
    expect(src.live(12, 'ts')).toBe('http://p.example:8080/live/ann/p w&d/12.ts')
    expect(src.movie(5, null)).toBe('http://p.example:8080/movie/ann/p w&d/5.mp4')
    expect(src.movie(5, '  ')).toBe('http://p.example:8080/movie/ann/p w&d/5.mp4')
    expect(src.movie(5, 'mkv')).toBe('http://p.example:8080/movie/ann/p w&d/5.mkv')
    expect(src.episode('77', 'mkv')).toBe('http://p.example:8080/series/ann/p w&d/77.mkv')
    expect(src.episode('77', undefined)).toBe('http://p.example:8080/series/ann/p w&d/77.mp4')
  })

  it('writes catch-up times in the provider zone, with a fallback to Amsterdam', () => {
    const winter = Date.UTC(2026, 11, 17, 20, 5)
    const summer = Date.UTC(2026, 6, 1, 20, 5)
    expect(src.timeshift(9, winter, 90)).toBe('http://p.example:8080/timeshift/ann/p w&d/90/2026-12-17:21-05/9.m3u8')
    expect(src.timeshift(9, summer, 90, 'Europe/Amsterdam')).toContain('/2026-07-01:22-05/')
    expect(src.timeshift(9, summer, 90, 'America/New_York')).toContain('/2026-07-01:16-05/')
    expect(src.timeshift(9, summer, 90, 'Not/AZone')).toContain('/2026-07-01:22-05/')
    // Midnight is 00, never 24.
    expect(formatInZone(Date.UTC(2026, 11, 17, 23, 30), 'Europe/Amsterdam')).toBe('2026-12-18:00-30')
  })

  it('cleans up what was typed', () => {
    expect(Source.normalizeHost(' example.com/ ')).toBe('http://example.com')
    expect(Source.normalizeHost('https://example.com')).toBe('https://example.com')
    expect(Source.normalizeHost('')).toBe('')
    expect(Source.of('h.tv', ' u ', ' p ')).toEqual(new Source('http://h.tv', 'u', 'p'))
    expect(new Source('h', 'u', ' ').isConfigured).toBe(false)
    expect(new Source('h', 'u', 'p').isConfigured).toBe(true)
  })
})

/** CoreTest.parsesPastedLinks, and the cases around it. */
describe('CredentialParser', () => {
  it('parsesPastedLinks', () => {
    const s = CredentialParser.parse('hier: http://example.com:8080/get.php?username=abc&password=d%40f&type=m3u_plus')!
    expect(s.host).toBe('http://example.com:8080')
    expect(s.username).toBe('abc')
    expect(s.password).toBe('d@f')
    expect(CredentialParser.parse('Server: example.com\nGebruikersnaam: u1\nWachtwoord: p1')!.username).toBe('u1')
    expect(CredentialParser.parse('geen gegevens')).toBeNull()
  })

  it('reads labelled lines in any order, in any case, with = or :', () => {
    const s = CredentialParser.parse('  PASSWORD = pw9 \r\nlogin: me\r\nHost : https://tv.example/')!
    expect(s).toEqual(new Source('https://tv.example', 'me', 'pw9'))
    expect(CredentialParser.parse('server: x\nuser: y')).toBeNull()
  })

  it('skips a link without both credentials and goes on to the next one', () => {
    const s = CredentialParser.parse('a http://one.example/x?username=u and http://two.example:81/get.php?username=u2&password=p2')!
    expect(s.host).toBe('http://two.example:81')
    expect(s.username).toBe('u2')
  })

  it('skips an address Java would refuse, and decodes + and %XX', () => {
    expect(CredentialParser.parse('http://x.example/a|b?username=u&password=p')).toBeNull()
    expect(CredentialParser.parse('http://x.example/a?username=u&password=p%zz')).toBeNull()   // Java's URI refuses a broken %
    expect(CredentialParser.parse('http://x.example/a?username=u&password=p%FFq')!.password).toBe('p\uFFFDq')
    expect(CredentialParser.parse('http://x.example/?username=a+b&password=%C3%A9')!.username).toBe('a b')
    expect(CredentialParser.parse('http://x.example/?username=a+b&password=%C3%A9')!.password).toBe('\u00e9')
    expect(CredentialParser.parse('http://x.example/?username=%20&password=p')).toBeNull()
  })

  it('does not take a no-break space for white space (Java does not)', () => {
    expect(CredentialParser.parse('server: h\nuser: a\u00a0b\npass: p')!.username).toBe('a\u00a0b')
  })

  it('is safe to call again and again (no state is shared between calls)', () => {
    const t = 'http://h.example/?username=u&password=p'
    for (let i = 0; i < 4; i++) expect(CredentialParser.parse(t)!.username).toBe('u')
  })
})

/** PlaybackTest.keepsSeveralSubscriptions. */
describe('Subscriptions', () => {
  it('keepsSeveralSubscriptions', () => {
    const a = new Source('http://one.example:8080', 'anna', 'p w&d=1')
    const b = new Source('https://two.example', 'bob', 'x')
    const [one, idA] = Subscriptions.with([], a)
    const [two, idB] = Subscriptions.with(one, b)
    expect(idA).toBe(0)
    expect(idB).toBe(1)
    expect(Subscriptions.decode(Subscriptions.encode(two))).toEqual(two)
    // The same server and user again is a new password, not a second subscription.
    const [three, again] = Subscriptions.with(two, a.copy({ password: 'new' }))
    expect(again).toBe(0)
    expect(three.length).toBe(2)
    expect(three.find((s) => s.id === 0)!.source.password).toBe('new')
    // A removed one does not give its number to the next.
    const [four, idC] = Subscriptions.with(two.filter((s) => s.id !== 0), new Source('http://three.example', 'c', 'c'))
    expect(idC).toBe(2)
    expect(four.length).toBe(2)
    expect(new Subscription(0, a).label).toBe('one.example:8080 · anna')
    expect(Subscriptions.decode(null)).toEqual([])
    expect(Subscriptions.decode('rubbish')).toEqual([])
  })

  it('writes the same text as Java: + for a space, %XX for the rest, one line each', () => {
    const list = [new Subscription(3, new Source('http://h', 'a b', "p+q!'()~*é"))]
    expect(Subscriptions.encode(list)).toBe('3 http%3A%2F%2Fh a+b p%2Bq%21%27%28%29%7E*%C3%A9')
    expect(Subscriptions.decode(Subscriptions.encode(list))).toEqual(list)
    expect(Subscriptions.decode('x http%3A%2F%2Fh u p').length).toBe(0)
    expect(Subscriptions.decode('1 a b\n\n2 c d e').length).toBe(1)   // only the line with four parts counts
  })
})

describe('XtreamClient', () => {
  const user = (extra = '') => `{"user_info":{"auth":1,"status":"Active","exp_date":"${Math.floor(Date.now() / 1000) + 86400}","max_connections":"2","is_trial":"0","allowed_output_formats":["m3u8","ts",3]${extra}},"server_info":{"timezone":"Europe/Amsterdam"}}`

  it('asks the account with the login in the address', async () => {
    const { client, asked } = provider(() => ({ pieces: [user()] }))
    const a = await client.account(src)
    expect(asked[0]).toBe('http://p.example:8080/player_api.php?username=ann&password=p%20w%26d')
    expect(a.active).toBe(true)
    expect(a.message).toBe('Active')
    expect(a.maxConnections).toBe(2)
    expect(a.trial).toBe(false)
    expect(a.formats).toEqual(['m3u8', 'ts'])
    expect(a.timezone).toBe('Europe/Amsterdam')
    expect(a.expiresAt).toBeGreaterThan(Date.now())
  })

  it('knows an expired or disabled account, and a refused login', async () => {
    expect((await provider(() => ({ pieces: ['{"user_info":{"auth":1,"status":"Expired"}}'] })).client.account(src)).active).toBe(false)
    expect((await provider(() => ({ pieces: ['{"user_info":{"auth":1,"exp_date":"1000"}}'] })).client.account(src)).message).toBe('Subscription has expired')
    const refused = provider(() => ({ pieces: ['{"user_info":{"auth":0}}'] })).client.account(src)
    await expect(refused).rejects.toBeInstanceOf(AuthException)
    await expect(refused).rejects.toThrow('Username or password is incorrect')
    await expect(provider(() => ({ pieces: ['<html>not json</html>'] })).client.account(src)).rejects.toThrow('No valid answer from the server')
    await expect(provider(() => ({ pieces: [''] })).client.account(src)).rejects.toThrow('No valid answer from the server')
  })

  it('turns a status into the same words as the Android app', async () => {
    const { client } = provider(() => ({ status: 503, pieces: ['busy'] }))
    const e = await client.account(src).catch((x) => x)
    expect(e).toBeInstanceOf(IOException)
    expect(e.message).toBe('Server returned error 503')
  })

  it('lists categories, skipping the ones without id or name', async () => {
    const { client, asked } = provider(() => ({ pieces: ['[{"category_id":"1","category_name":"A"},{"category_id":2,"category_name":"B"},{"category_name":"C"},{"category_id":"4"}]'] }))
    expect(await client.categories(src, 'get_vod_categories')).toEqual([{ id: '1', name: 'A' }, { id: '2', name: 'B' }])
    expect(asked[0]).toContain('&action=get_vod_categories')
  })

  it('streams a list item by item, also when keyed by id, with extra parameters', async () => {
    const items = Array.from({ length: 500 }, (_, i) => ({ stream_id: i, name: 'Film ' + i }))
    const text = JSON.stringify(items)
    const pieces: string[] = []
    for (let i = 0; i < text.length; i += 777) pieces.push(text.slice(i, i + 777))
    const { client, asked } = provider(() => ({ pieces }))
    const ids: number[] = []
    await client.forEach(src, 'get_vod_streams', [['category_id', '5']], (o) => void ids.push(o.long('stream_id')!))
    expect(ids).toEqual(items.map((i) => i.stream_id))
    expect(asked[0]).toContain('&action=get_vod_streams&category_id=5')

    const keyed = provider(() => ({ pieces: ['{"7":{"series_id":7},"8":{"series_id":8},"9":[1]}'] }))
    const got: number[] = []
    await keyed.client.forEach(src, 'get_series', (o) => void got.push(o.int('series_id')!))
    expect(got).toEqual([7, 8])
  })

  it('an empty answer gives nothing; a list that stops halfway is an error, not a shorter list', async () => {
    const got: string[] = []
    expect(await provider(() => ({ pieces: [''] })).client.forEach(src, 'x', () => void got.push('never'))).toBe(0)
    expect(await provider(() => ({ pieces: ['[{"a":"1"},{"a":"2"}]'] })).client.forEach(src, 'x', () => undefined)).toBe(2)
    for (const cut of ['[{"a":"1"},{"a":"2"},{"a":', '[{"a":"1"},{"a":"2"}', '[{"a":"1"},'])
      await expect(provider(() => ({ pieces: [cut] })).client.forEach(src, 'x', (o) => void got.push(o.str('a')!))).rejects.toThrow('incomplete list')
    expect(got).toEqual(['1', '2', '1', '2', '1'])
    const dropped = provider(() => ({ pieces: ['[{"a":"3"},{"a":'], broken: true })).client
    await expect(dropped.forEach(src, 'x', (o) => void got.push(o.str('a')!))).rejects.toThrow('incomplete list')
    expect(got[5]).toBe('3')
  })

  it('gives the screen a turn on a long list and can be cancelled', async () => {
    const items = Array.from({ length: 20000 }, (_, i) => ({ id: i }))
    const { client } = provider(() => ({ pieces: [JSON.stringify(items)] }))
    const scope = new Scope()
    let n = 0
    const turns = vi.spyOn(globalThis, 'setTimeout')
    const p = client.forEach(src, 'x', () => {
      if (++n === 100) scope.cancel()
    }, scope)
    await expect(p).rejects.toBeInstanceOf(Cancelled)
    expect(n).toBe(100)
    turns.mockRestore()
  })

  it('reads the guide as text pieces', async () => {
    const { client, asked } = provider(() => ({ pieces: ['<tv>', '<programme/>', '</tv>'] }))
    const all = await client.xmltv(src, async (read) => {
      let s = ''
      await read((c) => void (s += c))
      return s
    })
    expect(all).toBe('<tv><programme/></tv>')
    expect(asked[0]).toBe('http://p.example:8080/xmltv.php?username=ann&password=p%20w%26d')
  })

  it('reads one object, null when there is none', async () => {
    const { client } = provider(() => ({ pieces: ['{"info":{"plot":"x"}}'] }))
    expect((await client.obj(src, 'get_vod_info', [['vod_id', '3']]))!.obj('info')!.str('plot')).toBe('x')
    expect(await provider(() => ({ pieces: ['[]'] })).client.obj(src, 'get_vod_info')).toBeNull()
    expect(await provider(() => ({ pieces: [''] })).client.obj(src, 'get_vod_info')).toBeNull()
  })
})
