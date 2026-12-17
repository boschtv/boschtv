import 'fake-indexeddb/auto'
import { describe, expect, it } from 'vitest'
import { Genre, Service } from '../core/Taxonomy'
import { maskOr } from '../core/Kt'
import { Http, HttpError } from '../kit/http'
import { AppDatabase } from './db/AppDatabase'
import { EpisodeEntity, TitleCore } from './db/Entities'
import { MemoryStorage, Prefs } from './Prefs'
import { Trends, tmdbGenres, youtubeId } from './Trends'

// tmdbGenres is tested in Kotlin's LighterSyncTest; the rest below is new (Kotlin has no test for Trends).
describe('tmdbGenres', () => {
  it('tmdbGenreIdsMapToOurs', () => {
    expect(tmdbGenres([35, 10749])).toBe(maskOr(Genre.COMEDY.bit, Genre.ROMANCE.bit))
    expect(tmdbGenres([10759])).toBe(maskOr(Genre.ACTION.bit, Genre.ADVENTURE.bit)) // series: Action & Adventure
    expect(tmdbGenres([10765])).toBe(maskOr(Genre.SCIFI.bit, Genre.FANTASY.bit))
    expect(tmdbGenres([10766])).toBe(Genre.DRAMA.bit) // Soap
    // Kids, News, Talk, TV Movie say nothing: kids' titles stay decided by the provider's categories.
    expect(tmdbGenres([10762, 10763, 10767, 10770])).toBe(0)
    expect(tmdbGenres([])).toBe(0)
  })
})

describe('youtubeId', () => {
  it('takes a bare id and the usual links, nothing else', () => {
    expect(youtubeId('dQw4w9WgXcQ')).toBe('dQw4w9WgXcQ')
    expect(youtubeId(' dQw4w9WgXcQ ')).toBe('dQw4w9WgXcQ')
    expect(youtubeId('https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=1')).toBe('dQw4w9WgXcQ')
    expect(youtubeId('https://youtu.be/dQw4w9WgXcQ')).toBe('dQw4w9WgXcQ')
    expect(youtubeId('https://www.youtube.com/shorts/dQw4w9WgXcQ')).toBe('dQw4w9WgXcQ')
    expect(youtubeId('not a video')).toBeNull()
  })
})

let n = 100
const core = (key: string, name = key): TitleCore =>
  TitleCore({
    key, kind: key[0] === 'm' ? 0 : 1, sourceId: 1, name, search: name, year: 2000, poster: null, container: 'mkv', addedTs: 100, rating: 5, lang: 0,
    pGenres: 0, services: 0, flags: 0, topRank: 0, alts: null, pPlot: null, pBackdrop: null, gen: 1,
  })

/** A fake TMDB: [answer] gets the path after /3/ and its query, and returns JSON, or a status number. */
function setup(answer: (path: string, query: URLSearchParams) => unknown) {
  const asked: string[] = []
  const http = {
    json: async (url: string) => {
      const path = url.replace('https://api.themoviedb.org/3/', '')
      asked.push(path)
      const [p, q] = path.split('?')
      const a = answer(p, new URLSearchParams(q ?? ''))
      if (typeof a === 'number') throw new HttpError(a, url)
      return a
    },
  } as unknown as Http
  return { http, asked }
}

async function make(answer: (path: string, query: URLSearchParams) => unknown, token = 'tok') {
  const db = await AppDatabase.create(n++, { saveDelayMs: 0 })
  const prefs = new Prefs(new MemoryStorage())
  const { http, asked } = setup(answer)
  return { db, prefs, asked, trends: new Trends(db, http, prefs, token) }
}

describe('Trends', () => {
  it('is off without a token and asks nothing', async () => {
    const { trends, asked } = await make(() => ({}), ' ')
    expect(trends.enabled).toBe(false)
    expect(await trends.refresh(true)).toBe(false)
    expect(await trends.lookUp(10)).toBe(0)
    expect(await trends.cast('m:t1')).toEqual([])
    expect(await trends.filmOnTv('X', null)).toBeNull()
    expect(asked).toEqual([])
  })

  it('stores the recommendations once, in TMDB order, and the posters of the list', async () => {
    const { trends, db, asked } = await make((p) => (p.endsWith('/recommendations') ? { results: [{ id: 5, poster_path: '/a.jpg' }, { id: 6 }, { id: 5 }] } : {}))
    await db.catalog().upsertTitles([core('m:t5')])
    expect(await trends.knownRecommendations('m:t1')).toEqual([])
    expect(await trends.recommendations('m:t1')).toEqual(['m:t5', 'm:t6', 'm:t5', 'm:t5', 'm:t6', 'm:t5'])
    // Stored without repeats.
    expect(await trends.knownRecommendations('m:t1')).toEqual(['m:t5', 'm:t6'])
    const before = asked.length
    expect(await trends.recommendations('m:t1')).toEqual(['m:t5', 'm:t6'])
    expect(asked.length).toBe(before)
    expect((await db.catalog().title('m:t5'))!.tPoster).toBe('https://image.tmdb.org/t/p/w342/a.jpg')
    expect(await trends.recommendations('m:n:no id:2000')).toEqual([])
  })

  it('looks a title up: poster, genres, plot, runtime, textless backdrop and a wide logo', async () => {
    const { trends, db } = await make((p) =>
      p.startsWith('movie/9')
        ? {
            title: 'Nine', original_title: 'Nine', poster_path: '/p.jpg', backdrop_path: '/b.jpg', overview: 'A plot.', runtime: 101, genres: [{ id: 35 }],
            original_language: 'en',
            images: {
              backdrops: [{ iso_639_1: null, file_path: '/t1.jpg' }, { iso_639_1: 'nl', file_path: '/w.jpg', aspect_ratio: 1.78, width: 1920 }],
              logos: [
                { iso_639_1: 'en', file_path: '/l-en.png', aspect_ratio: 3, height: 200 },
                { iso_639_1: 'nl', file_path: '/l-nl-small.png', aspect_ratio: 3, height: 50 },
                { iso_639_1: 'nl', file_path: '/l-emblem.png', aspect_ratio: 1, height: 300 },
              ],
            },
          }
        : 404)
    await db.catalog().upsertTitles([core('m:t9', 'Nine'), core('m:t10', 'Ten')])
    let batches = 0
    expect(await trends.lookUp(10, async () => { batches++ })).toBe(2)
    expect(batches).toBe(1)
    const t = (await db.catalog().title('m:t9'))!
    expect(t.tPoster).toBe('https://image.tmdb.org/t/p/w342/p.jpg')
    expect(t.tBackdrop).toBe('https://image.tmdb.org/t/p/w1280/t1.jpg')
    expect(t.lPlot).toBe('A plot.')
    expect(t.tRuntime).toBe(101)
    expect(t.tGenres).toBe(Genre.COMEDY.bit)
    expect(t.tLogo).toBe('https://image.tmdb.org/t/p/w500/l-nl-small.png') // the viewer's language first, even if small
    expect(t.tCard).toBe('https://image.tmdb.org/t/p/w780/w.jpg')
    // A 404 is an answer ("no such title"): marked as looked up, with nothing from TMDB.
    expect((await db.catalog().title('m:t10'))!.tmdbAt).toBeGreaterThan(0)
  })

  it('leaves everything unmarked when TMDB cannot be reached', async () => {
    const { trends, db } = await make(() => 429)
    await db.catalog().upsertTitles([core('m:t9')])
    expect(await trends.lookUp(10)).toBe(0)
    expect((await db.catalog().title('m:t9'))!.tmdbAt).toBe(0)
  })

  it('keeps the provider title when the TMDB id names another title', async () => {
    const { trends, db } = await make(() => ({ title: 'Something Else', original_title: 'Something Else', poster_path: '/x.jpg', overview: 'x' }))
    await db.catalog().upsertTitles([core('m:t9', 'Nine')])
    expect(await trends.lookUp(10)).toBe(1)
    const t = (await db.catalog().title('m:t9'))!
    expect(t.tmdbAt).toBeGreaterThan(0)
    expect(t.tPoster).toBe('')
  })

  it('reads the cast: those with a photo, the part they played most', async () => {
    const { trends } = await make(() => ({
      cast: [
        { id: 1, name: 'A', profile_path: '/a.jpg', roles: [{ character: 'Hero' }] },
        { id: 2, name: 'B', profile_path: null, character: 'X' },
        { id: 3, name: 'C', profile_path: '/c.jpg', character: 'Villain' },
      ],
    }))
    expect(await trends.cast('s:t1')).toEqual([
      { id: 1, name: 'A', role: 'Hero', photo: 'https://image.tmdb.org/t/p/w185/a.jpg' },
      { id: 3, name: 'C', role: 'Villain', photo: 'https://image.tmdb.org/t/p/w185/c.jpg' },
    ])
  })

  it("lists a person's titles, best known first, without repeats", async () => {
    const { trends } = await make(() => ({
      cast: [
        { id: 1, media_type: 'movie', popularity: 5 }, { id: 2, media_type: 'tv', popularity: 9 },
        { id: 1, media_type: 'movie', popularity: 1 }, { id: 3, media_type: 'person', popularity: 99 },
      ],
    }))
    expect(await trends.personTitles(7)).toEqual(['s:t2', 'm:t1'])
  })

  it("finds a trailer: TMDB's official trailer before a teaser, falling back to English", async () => {
    const { trends, db } = await make((_p, q) =>
      q.get('language') === 'nl-NL' ? { results: [] } : {
        results: [
          { site: 'YouTube', type: 'Teaser', key: 'teaser00001', official: true },
          { site: 'Vimeo', type: 'Trailer', key: 'vimeo000001', official: true },
          { site: 'YouTube', type: 'Trailer', key: 'unofficial01', official: false },
          { site: 'YouTube', type: 'Trailer', key: 'official0001', official: true },
        ],
      })
    await db.catalog().upsertTitles([core('m:t1')])
    expect(await trends.trailer('m:t1')).toBe('official0001')
    expect(await trends.trailer('m:n:x:1')).toBeNull()
  })

  it('fills in an episode from TMDB, in English when the home language has nothing', async () => {
    const { trends, asked } = await make((p, q) => {
      if (!p.startsWith('tv/7/season/1')) return {}
      return q.get('language') === 'nl-NL'
        ? { episodes: [{ episode_number: 1, name: 'Aflevering 1', overview: '', still_path: '/s1.jpg' }] }
        : { episodes: [{ episode_number: 1, name: 'Pilot', overview: 'First one.', still_path: '/s1.jpg' }] }
    })
    const ep = (number: number, o: Partial<EpisodeEntity> = {}) =>
      EpisodeEntity({ id: 'e' + number, titleKey: 's:t7', season: 1, number, name: 'Episode ' + number, container: 'mkv', durationSecs: 0, image: null, plot: null, ...o })
    const out = await trends.completeEpisodes([ep(1), ep(2, { name: 'Named', image: 'i', plot: 'p' })])
    expect(out[0].name).toBe('Pilot')
    expect(out[0].image).toBe('https://image.tmdb.org/t/p/w300/s1.jpg')
    expect(out[0].plot).toBe('First one.')
    expect(out[1].name).toBe('Named')
    expect(asked.length).toBe(2) // Dutch, then English
  })

  it('finds a film on TV by title, and says so when TMDB does not know it', async () => {
    const { trends } = await make((_p, q) => ({
      results: q.get('query') === 'Nine' ? [{ title: 'Nine', poster_path: '/p.jpg', backdrop_path: '/b.jpg', vote_average: 7.5, overview: 'o' }] : [{ title: 'Other' }],
    }))
    const art = await trends.filmOnTv('Nine', 2009)
    expect(art).toEqual({ poster: 'https://image.tmdb.org/t/p/w342/p.jpg', backdrop: 'https://image.tmdb.org/t/p/w1280/b.jpg', rating: 7.5, plot: 'o', libraryKey: null })
    const none = await trends.filmOnTv('Eleven', null)
    expect(none).not.toBeNull()
    expect(none!.poster).toBeNull()
  })

  it('refreshes the lists and logos, at most twice a day', async () => {
    const { trends, db, prefs } = await make((p) => {
      if (p.startsWith('watch/providers')) return { results: [{ provider_name: 'Netflix', logo_path: '/n.jpg', display_priority: 1 }, { provider_name: 'Netflix Kids', logo_path: '/k.jpg' }] }
      if (p.startsWith('trending')) return { results: [{ id: 1, media_type: 'movie', poster_path: '/a.jpg' }, { id: 2, media_type: 'tv' }, { id: 3, media_type: 'person' }] }
      if (p.startsWith('discover/tv')) return { results: [{ id: 20 }, { id: 21 }] }
      return { results: [{ id: 10 }] }
    })
    expect(await trends.refresh(false)).toBe(true)
    expect(await db.trends().keys('trend')).toEqual(['m:t1', 's:t2'])
    expect(await db.trends().keys('svc:NETFLIX')).toEqual(['s:t20', 'm:t10', 's:t21'])
    expect(trends.logos.value.get(Service.NETFLIX)).toBe('/n.jpg')
    expect(await prefs.serviceLogos()).toContain('NETFLIX=/n.jpg')
    expect(await trends.refresh(false)).toBe(false)
  }, 60_000)
})
