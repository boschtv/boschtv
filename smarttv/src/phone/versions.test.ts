import { afterEach, describe, expect, it } from 'vitest'
import type { AppContainer } from '../App'
import { FileInfo } from '../core/FileInfo'
import { Version } from '../data/Catalog'
import type { TitleEntity } from '../data/db/Entities'
import { Playback } from '../player/Playback'
import { MemoryStorage } from '../data/Prefs'
import { filmFile, weigh, weightLine } from './versions'

const file = (kbps: number) => new FileInfo(1920, 800, 'HEVC', null, kbps)

describe('how large a file is', () => {
  it('is worked out from its bitrate and length, and says so', () => {
    expect(weightLine(weigh('http://p/movie/1.mkv', file(5000), 7200))).toBe('± 4.5 GB')
    expect(weightLine(weigh(null, file(1500), 2400))).toBe('± 450 MB')
  })

  it('says nothing when the provider does not, or says something that cannot be', () => {
    for (const [f, secs] of [[null, 7200], [file(0), 7200], [file(5000), 0], [file(5_000_000), 7200]] as const) {
      expect(weightLine(weigh('http://p/movie/2.mkv', f, secs))).toBeNull()
    }
  })
})

describe('the file Play starts', () => {
  afterEach(() => {
    Playback.storage = new MemoryStorage()
  })
  const all = [new Version(1, 'mkv', 'original'), new Version(2, 'mkv', '4K'), new Version(3, 'mkv', 'dub:nl')]
  const c = { catalog: { allVersions: () => all, sharper: () => [] } } as unknown as AppContainer
  const film = { key: 'm:t1' } as TitleEntity

  it('is the one watched last, while the provider still has it; else the regular one', () => {
    expect(filmFile(c, film, 3).streamId).toBe(3)
    expect(filmFile(c, film, 77).streamId).toBe(1)
    expect(filmFile(c, film, null).streamId).toBe(1)
  })
})
