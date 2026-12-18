import { describe, expect, it } from 'vitest'
import { KIND_MOVIE } from './db/Entities'
import { LiveArt } from './LiveArt'
import type { Catalog } from './Catalog'
import { NO_ART, type FilmArt, type Trends } from './Trends'

const airing = (title: string, year: number | null = null) => ({
  channelId: 1, channelName: 'NPO 1', logo: null, family: '0/npo1', start: 1, stop: 2, title, description: null, subtitle: null,
  categories: null, genres: 0, episode: null, image: null, year,
})

const card = (title: string, year: number | null, kind = KIND_MOVIE) => ({ key: 'm:' + title, kind, title, year, poster: 'p', backdrop: 'b', rating: 7.5, plot: 'plot' })

function make(library: ReturnType<typeof card>[], tmdb: (title: string) => FilmArt | null | Error) {
  const asked: string[] = []
  const catalog = { search: async () => library } as unknown as Catalog
  const trends = {
    filmOnTv: async (title: string) => {
      asked.push(title)
      const r = tmdb(title)
      if (r instanceof Error) throw r
      return r
    },
  } as unknown as Trends
  return { art: new LiveArt(catalog, trends), asked }
}

describe('LiveArt', () => {
  it('takes the poster from your own library first, so Watch now is possible', async () => {
    const { art, asked } = make([card('Heat', 1995)], () => null)
    await art.fetch([airing('Heat', 1996)])
    expect(art.of(airing('Heat', 1996))).toEqual({ poster: 'p', backdrop: 'b', rating: 7.5, plot: 'plot', libraryKey: 'm:Heat' })
    expect(asked).toEqual([])
    expect(art.version.value).toBe(1)
  })

  it('asks TMDB when the library has a different film or a series of the same name, and remembers that nobody knows one', async () => {
    const { art, asked } = make([card('Heat', 2001), card('Heat', 1995, 1)], (title) => (title === 'Heat' ? { poster: 'tp', backdrop: null, rating: 8, plot: null, libraryKey: null } : NO_ART))
    await art.fetch([airing('Heat', 1995), airing('Unknown film')])
    expect(art.of(airing('Heat', 1995))!.poster).toBe('tp')
    expect(art.of(airing('Unknown film'))).toBeNull()
    expect(art.version.value).toBe(1)
    await art.fetch([airing('Heat', 1995), airing('Unknown film')])
    expect(asked).toEqual(['Heat', 'Unknown film'])
    expect(art.version.value).toBe(1)
  })

  it('asks again later when TMDB could not be reached, and asks each film once per batch', async () => {
    let up = false
    const { art, asked } = make([], () => (up ? { poster: 'x', backdrop: null, rating: 1, plot: null, libraryKey: null } : new Error('offline')))
    await art.fetch([airing('A'), airing('A'), airing('B')])
    expect(asked.sort()).toEqual(['A', 'B'])
    expect(art.version.value).toBe(0)
    up = true
    await art.fetch([airing('A')])
    expect(art.of(airing('A'))!.poster).toBe('x')
  })

  it('looks up at most 120 films at a time', async () => {
    const { art, asked } = make([], () => NO_ART)
    await art.fetch(Array.from({ length: 150 }, (_, i) => airing('Film ' + i)))
    expect(asked.length).toBe(120)
  })
})
