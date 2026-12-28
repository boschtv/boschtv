import { describe, expect, it } from 'vitest'
import { FileInfo } from '../core/FileInfo'
import { FileInfos, KnownFile } from './FileInfos'
import { MemoryStorage } from './Prefs'

describe('FileInfos', () => {
  /** The picture that played beats the provider's word, and the provider's bitrate ours. As FileInfoTest.kt. */
  it('remembersWhatIsKnownOfAFile', () => {
    const told = KnownFile.NOTHING.told(new FileInfo(3840, 2160, 'HEVC', null, 0))
    const seen = told.seen(new FileInfo(1920, 1080, null, null, 4200))
    expect(seen.info).toEqual(new FileInfo(1920, 1080, 'HEVC', null, 4200))
    expect(seen.told(new FileInfo(3840, 2160, 'H.264', null, 5000)).info).toEqual(new FileInfo(1920, 1080, 'HEVC', null, 5000))
    expect(seen.told(null)).toEqual(seen)
    for (const k of [KnownFile.NOTHING, told, seen, KnownFile.NOTHING.told(null)]) expect(KnownFile.read(k.saved())).toEqual(k)
    expect(KnownFile.read('1;2')).toEqual(KnownFile.NOTHING)
  })

  it('keeps them for each subscription, also after a restart', () => {
    const storage = new MemoryStorage()
    const f = new FileInfo(1920, 1080, 'HEVC', null, 0)
    new FileInfos(storage, 1).change(FileInfos.film(5), (it) => it.told(f))
    expect(new FileInfos(storage, 1).get(FileInfos.film(5))).toEqual(new KnownFile(f, true))
    expect(new FileInfos(storage, 2).get(FileInfos.film(5))).toEqual(KnownFile.NOTHING)
    expect(new FileInfos(storage, 1).get(FileInfos.series(5))).toEqual(KnownFile.NOTHING)
    new FileInfos(storage, 2).change(FileInfos.film(5), (it) => it.told(f))
    new FileInfos(storage, 1).clear()
    expect(new FileInfos(storage, 1).get(FileInfos.film(5))).toEqual(KnownFile.NOTHING)
    expect(new FileInfos(storage, 2).get(FileInfos.film(5)).info).toEqual(f)
  })
})
