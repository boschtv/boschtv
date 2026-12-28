import { describe, expect, it } from 'vitest'
import { Downloads, type DownloadInfo } from './downloads'

const info = (more: Partial<DownloadInfo> = {}): DownloadInfo => ({
  subscription: 3, titleKey: 'm:t1', name: 'Sintel', line: '2010', genres: 0, streamId: 7, container: 'mkv', episodeId: null,
  season: 0, number: 0, durationSecs: 888, poster: null, still: null, same: [], ...more,
})
const film = 'http://tv.example:80/movie/me/secret/7.mkv'

async function open(items: Array<{ key: string; info: DownloadInfo; state: string }>) {
  const asked: Array<[string, Record<string, unknown>]> = []
  let tell: (list: unknown) => void = () => {}
  const list = () => ({ items: items.map((x) => ({ key: x.key, info: JSON.stringify(x.info), state: x.state, bytes: 5, total: 10 })), free: 100, mobileData: false, held: false })
  const d = new Downloads()
  await d.start({ list: async () => list(), listen: (f) => void (tell = f), ask: (what, more) => void asked.push([what, more]) })
  d.use(3, [3])
  return { d, asked, tell: (l: unknown) => tell(l) }
}

describe('Downloads', () => {
  it('names a file after its provider, kind and number, without the login', async () => {
    const { d } = await open([])
    expect(d.keyOf(film)).toBe('movie-3-7.mkv')
    expect(d.keyOf('http://tv.example/series/me/secret/e11.MP4')).toBe('series-3-e11.mp4')
    expect(d.keyOf('http://tv.example/live/me/secret/7.ts')).toBeNull()
    expect(d.keyOf('http://tv.example/movie/me/secret/..%2Fx.mkv')).toBeNull()
  })

  it('plays the kept file once it is whole', async () => {
    expect((await open([{ key: 'movie-3-7.mkv', info: info(), state: 'loading' }])).d.fileFor(film, true)).toBeNull()
    expect((await open([{ key: 'movie-3-7.mkv', info: info(), state: 'done' }])).d.fileFor(film, true)).toBe('movie-3-7.mkv')
  })

  it('plays the kept file for another of the same film, until the viewer picks one', async () => {
    const { d } = await open([{ key: 'movie-3-9.mkv', info: info({ streamId: 9, same: ['movie-3-7.mkv', 'movie-3-8.mkv', 'movie-3-9.mkv'] }), state: 'done' }])
    expect(d.fileFor(film, true)).toBe('movie-3-9.mkv')
    expect(d.fileFor(film, true)).toBe('movie-3-9.mkv')
    const picked = film.replace('7.mkv', '8.mkv')
    expect(d.fileFor(picked, true)).toBeNull()
    d.closed()
    expect(d.fileFor(film, true)).toBe('movie-3-9.mkv')
    expect(d.fileFor(film, false)).toBe('movie-3-9.mkv')
  })

  it('takes away what was kept from a provider that is gone', async () => {
    const { asked } = await open([{ key: 'movie-2-7.mkv', info: info({ subscription: 2 }), state: 'done' }, { key: 'movie-3-7.mkv', info: info(), state: 'done' }])
    expect(asked).toEqual([['remove', { key: 'movie-2-7.mkv' }]])
  })

  it('keeps what a download is when only its progress is told', async () => {
    const { d, tell } = await open([{ key: 'movie-3-7.mkv', info: info(), state: 'loading' }])
    tell({ items: [{ key: 'movie-3-7.mkv', info: '', state: 'loading', bytes: 8, total: 10 }, { key: 'movie-3-8.mkv', info: '', state: 'waiting', bytes: 0, total: 0 }], free: 90 })
    expect(d.list.value.items.map((x) => [x.info.name, x.bytes])).toEqual([['Sintel', 8]])
  })
})
