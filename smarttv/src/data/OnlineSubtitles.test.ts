// Ported from OnlineSubtitlesTest.kt: the search address, the search answer and the login body (the SRT, timing
// and picking parts are in core/OnlineSubtitles.test.ts; the phone page text is in setup/). The tests with
// a fake OpenSubtitles at the end are new: Kotlin has none for the download, the account or the kept files.
import 'fake-indexeddb/auto'
import { describe, expect, it } from 'vitest'
import { JsonObj } from '../core/Json'
import { Http, HttpError } from '../kit/http'
import { openIdb } from '../kit/idb'
import { MemoryKeyValue } from './KeyValue'
import { DownloadResult, OnlineSubtitles, SUBTITLE_STORES, SignIn, SubtitleWanted } from './OnlineSubtitles'
import { SubCandidate } from '../core/SubtitlePick'

describe('OnlineSubtitlesTest', () => {
  it('searchAddressIsSortedAndLowerCase', () => {
    const film = OnlineSubtitles.searchUrl(SubtitleWanted({ contentKey: 'm:t27205', tmdbId: '27205', episode: false, name: 'Inception', year: 2010, language: 'nl' }))
    expect(film).toBe('https://api.opensubtitles.com/api/v1/subtitles?languages=nl&tmdb_id=27205')
    const ep = OnlineSubtitles.searchUrl(SubtitleWanted({ contentKey: 's:t1396:1:1', tmdbId: '1396', episode: true, name: 'Breaking Bad', year: 2008, season: 1, number: 1, language: 'nl' }))
    expect(ep).toBe('https://api.opensubtitles.com/api/v1/subtitles?episode_number=1&languages=nl&parent_tmdb_id=1396&season_number=1')
    const byName = OnlineSubtitles.searchUrl(SubtitleWanted({ contentKey: 'm:n:x:2001', tmdbId: null, episode: false, name: 'Some Film', year: 2001, language: 'pt' }))
    expect(byName).toBe('https://api.opensubtitles.com/api/v1/subtitles?languages=pt-pt&query=some%20film&year=2001')
  })

  it('readsTheSearchAnswer', () => {
    const json = new JsonObj({
      data: [
        {
          attributes: {
            language: 'nl', release: 'Inception.2010.2160p', fps: 23.976, download_count: 5234.0,
            from_trusted: true, hearing_impaired: false, machine_translated: false, ai_translated: false,
            files: [{ file_id: 8494475.0 }],
          },
        },
        { attributes: { files: [] } },
      ],
    })
    const c = OnlineSubtitles.candidates(json)
    expect(c.length).toBe(1)
    expect(c[0].fileId).toBe(8494475)
    expect(c[0].downloads).toBe(5234)
    expect(c[0].trusted).toBe(true)
    expect(c[0].fps).toBe(23.976)
  })

  it('loginBodyEscapesThePassword', () => {
    expect(OnlineSubtitles.loginJson('floris', 'a"b\\c')).toBe('{"username":"floris","password":"a\\"b\\\\c"}')
  })
})

const SRT = '1\r\n00:00:01,000 --> 00:00:03,500\r\nHallo\r\n\r\n2\r\n00:00:05,000 --> 00:00:06,000\r\nDag\r\n'

interface Call {
  method: 'GET' | 'POST'
  url: string
  headers: Record<string, string>
  json?: unknown
  body?: string
}

/** A fake OpenSubtitles: [answer] gets each call and returns a status with a body (text or JSON), or throws. */
function fake(answer: (c: Call) => { status?: number; body?: unknown }) {
  const calls: Call[] = []
  const respond = async (method: 'GET' | 'POST', url: string, o: { headers?: Record<string, string>; json?: unknown; body?: string } = {}) => {
    const c: Call = { method, url, headers: o.headers ?? {}, json: o.json, body: o.body }
    calls.push(c)
    const a = answer(c)
    const status = a.status ?? 200
    if (status < 200 || status > 299) throw new HttpError(status, url, typeof a.body === 'string' ? a.body : JSON.stringify(a.body ?? {}))
    return {
      status,
      json: async () => (typeof a.body === 'string' ? JSON.parse(a.body) : a.body ?? null),
      text: async () => (typeof a.body === 'string' ? a.body : JSON.stringify(a.body)),
    }
  }
  const http = { get: (u: string, o?: object) => respond('GET', u, o), post: (u: string, o?: object) => respond('POST', u, o) } as unknown as Http
  return { http, calls }
}

let n = 0
async function make(answer: (c: Call) => { status?: number; body?: unknown }, apiKey = 'key') {
  const files = await openIdb({ name: 'subs-test-' + n++, version: 1, stores: SUBTITLE_STORES })
  const prefs = new MemoryKeyValue()
  const { http, calls } = fake(answer)
  const subs = new OnlineSubtitles(http, files, prefs, apiKey, 'BoschTV/2.0')
  await subs.ready
  return { subs, files, prefs, calls }
}

const want = SubtitleWanted({ contentKey: 'm:t1', tmdbId: '1', episode: false, name: 'One', year: 2000, language: 'nl' })
const cand = new SubCandidate(77, 'nl', 'Rel.2160p', 23.976, 100, true)

describe('OnlineSubtitles with a fake OpenSubtitles', () => {
  it('is off without a key and asks nothing', async () => {
    const { subs, calls } = await make(() => ({}), ' ')
    expect(subs.available).toBe(false)
    expect(await subs.search(want)).toEqual([])
    expect(await subs.download(want, cand)).toBe(DownloadResult.Failed)
    expect(calls).toEqual([])
  })

  it('searches once per film and language, with the app name in X-User-Agent', async () => {
    const { subs, calls } = await make(() => ({ body: { data: [{ attributes: { files: [{ file_id: 5 }], download_count: 3 } }] } }))
    expect((await subs.search(want)).map((c) => c.fileId)).toEqual([5])
    expect((await subs.search(want)).length).toBe(1)
    expect(calls.length).toBe(1)
    expect(calls[0].headers['Api-Key']).toBe('key')
    expect(calls[0].headers['X-User-Agent']).toBe('BoschTV/2.0')
    expect(calls[0].headers['User-Agent']).toBeUndefined()
  })

  it('does not remember a search that got no answer', async () => {
    let fail = true
    const { subs, calls } = await make(() => (fail ? { status: 500 } : { body: { data: [] } }))
    expect(await subs.search(want)).toEqual([])
    fail = false
    expect(await subs.search(want)).toEqual([])
    expect(calls.length).toBe(2)
  })

  it('downloads, keeps the file, and finds it again without asking', async () => {
    const { subs, calls } = await make((c) => (c.method === 'POST' ? { body: { link: 'https://dl.example/f.srt', remaining: 4 } } : { body: SRT }))
    const r = await subs.download(want, cand)
    expect(r.kind).toBe('Done')
    expect(calls[0].json).toEqual({ file_id: 77 })
    // The file's host allows only plain headers: nothing extra goes with that request.
    expect(calls[1].url).toBe('https://dl.example/f.srt')
    expect(calls[1].headers).toEqual({})
    const before = calls.length
    const saved = await subs.saved('m:t1', 'nl')
    expect(saved?.cues.cues.length).toBe(2)
    expect(saved?.fps).toBe(23.976)
    expect(saved?.release).toBe('Rel.2160p')
    expect(calls.length).toBe(before)
    expect(await subs.saved('m:t1', 'en')).toBeNull()
  })

  it('fails on a file with no lines in it', async () => {
    const { subs } = await make((c) => (c.method === 'POST' ? { body: { link: 'https://dl.example/f.srt' } } : { body: 'not subtitles' }))
    expect(await subs.download(want, cand)).toBe(DownloadResult.Failed)
    expect(await subs.saved('m:t1', 'nl')).toBeNull()
  })

  it('stops asking when the allowance is used up, until it resets', async () => {
    const { subs, calls } = await make(() => ({ status: 406, body: { reset_time_utc: '2999-01-01T00:00:00Z' } }))
    expect(await subs.download(want, cand)).toBe(DownloadResult.NoneLeft)
    expect(subs.noneLeftUntil).toBe(Date.parse('2999-01-01T00:00:00Z'))
    expect(subs.downloadsLeft()).toBe(false)
    expect(await subs.download(want, cand)).toBe(DownloadResult.NoneLeft)
    expect(calls.length).toBe(1)
  })

  it('treats a 429 about downloads like an empty allowance, and another 429 as a failure', async () => {
    const a = await make(() => ({ status: 429, body: { message: 'You have downloaded your allowed 5 subtitles' } }))
    expect(await a.subs.download(want, cand)).toBe(DownloadResult.NoneLeft)
    // Unknown reset: a few hours.
    expect(a.subs.noneLeftUntil).toBeGreaterThan(Date.now() + 5 * 3600_000)
    const b = await make(() => ({ status: 429, body: { message: 'slow down' } }))
    expect(await b.subs.download(want, cand)).toBe(DownloadResult.Failed)
  })

  it('keeps the timing correction per film and drops it at zero', async () => {
    const { subs } = await make(() => ({}))
    expect(await subs.offset('m:t1')).toBe(0)
    await subs.setOffset('m:t1', -1500)
    expect(await subs.offset('m:t1')).toBe(-1500)
    await subs.setOffset('m:t1', 0)
    expect(await subs.offset('m:t1')).toBe(0)
  })

  it('switches off in Settings and stays off after a restart', async () => {
    const { subs, prefs, files } = await make(() => ({}))
    expect(subs.enabled).toBe(true)
    await subs.setOn(false)
    expect(subs.enabled).toBe(false)
    expect(subs.on.value).toBe(false)
    const again = new OnlineSubtitles(fake(() => ({})).http, files, prefs, 'key', 'x')
    await again.ready
    expect(again.on.value).toBe(false)
  })

  it('signs in, downloads as that account, signs in again when the session ran out, and signs out', async () => {
    let session = 1
    const { subs, calls, prefs } = await make((c) => {
      if (c.url.endsWith('/login')) return { body: { token: 'tok' + session, base_url: 'vip-api.opensubtitles.com' } }
      if (c.method === 'POST') {
        if (c.headers.Authorization !== 'Bearer tok2') return { status: 401, body: {} }
        return { body: { link: 'https://dl.example/f.srt', remaining: 19 } }
      }
      return { body: SRT }
    })
    expect(await subs.signIn('  ann ', 'pw')).toBe(SignIn.OK)
    expect(subs.account.value).toBe('ann')
    expect(JSON.parse(calls[0].body as string)).toEqual({ username: 'ann', password: 'pw' })
    expect(calls[0].headers['Content-Type']).toBe('application/json')
    session = 2
    const r = await subs.download(want, cand)
    expect(r.kind).toBe('Done')
    // The download went to the account's own server, first with the old token, then with the new one.
    const posts = calls.filter((c) => c.method === 'POST' && c.url.endsWith('/download'))
    expect(posts.map((c) => c.url)).toEqual(['https://vip-api.opensubtitles.com/api/v1/download', 'https://vip-api.opensubtitles.com/api/v1/download'])
    await subs.signOut()
    expect(subs.account.value).toBeNull()
    expect(await prefs.get('subs.account_token')).toBeNull()
  })

  it('says when the password is wrong, and when the answer is a mess', async () => {
    const a = await make(() => ({ status: 401, body: {} }))
    expect(await a.subs.signIn('ann', 'bad')).toBe(SignIn.WRONG)
    expect(a.subs.account.value).toBeNull()
    const b = await make(() => ({ status: 500 }))
    expect(await b.subs.signIn('ann', 'pw')).toBe(SignIn.FAILED)
    const c = await make(() => ({ body: {} }))
    expect(await c.subs.signIn('ann', 'pw')).toBe(SignIn.FAILED)
    expect(await c.subs.signIn(' ', 'pw')).toBe(SignIn.FAILED)
    expect(await c.subs.signIn('ann', '')).toBe(SignIn.FAILED)
  })

  it("reads the account's quota, and nothing without an account", async () => {
    const { subs } = await make((c) =>
      c.url.endsWith('/login') ? { body: { token: 't' } } : { body: { data: { allowed_downloads: 20, remaining_downloads: 12 } } })
    expect(await subs.quota()).toBeNull()
    await subs.signIn('ann', 'pw')
    const q = await subs.quota()
    expect(q?.remaining).toBe(12)
    expect(q?.allowed).toBe(20)
  })

  it('keeps at most 300 files, the longest unused go first', async () => {
    const { subs, files } = await make((c) => (c.method === 'POST' ? { body: { link: 'https://dl.example/f.srt' } } : { body: SRT }))
    const rows = []
    for (let i = 0; i < 300; i++) rows.push({ name: `old${i}|nl`, fps: null, release: '', fileId: 0, modified: 1000 + i })
    await files.putMany('meta', rows)
    await files.putMany('srt', rows.map((r) => ({ name: r.name, text: SRT })))
    expect((await subs.download(want, cand)).kind).toBe('Done')
    expect(await files.count('meta')).toBe(300)
    expect(await files.get('srt', 'old0|nl')).toBeUndefined()
    expect(await files.get('srt', 'old1|nl')).toBeDefined()
    expect(await files.get('srt', 'm:t1|nl')).toBeDefined()
  })
})
