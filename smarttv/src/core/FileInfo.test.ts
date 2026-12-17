// Port of FileInfoTest.kt.
import { describe, expect, it } from 'vitest'
import { FileInfo } from './FileInfo'
import { JsonObj } from './Json'

const info = (video: Record<string, unknown> | null, bitrate: unknown = null): JsonObj => new JsonObj({ video, bitrate })

describe('FileInfoTest', () => {
  it('describesWhatTheProviderSays', () => {
    expect(FileInfo.of(info({ codec_name: 'h264', width: 1920, height: 800 }, '4521'))?.describe()).toBe('1080p · H.264 · 4.5 Mbps')
    expect(FileInfo.of(info({ codec_name: 'hevc', width: '3840', height: '2160', color_transfer: 'smpte2084' }))?.describe()).toBe('4K · HEVC · HDR10')
    expect(FileInfo.of(info({ codec_name: 'hevc', codec_tag_string: 'dvh1', width: 3840, height: 2160 }))?.describe()).toBe('4K · HEVC · Dolby Vision')
    expect(FileInfo.of(info({ codec_name: 'mpeg2video', width: 720, height: 576 }))?.describe()).toBe('SD · MPEG-2')
  })

  it('nothingUsefulIsNull', () => {
    expect(FileInfo.of(info(null))).toBeNull()
    expect(FileInfo.of(new JsonObj({ video: [], bitrate: '0' }))).toBeNull()
    expect(FileInfo.of(null)).toBeNull()
  })

  /** Some files carry their poster as a picture stream, and some panels describe that instead of the film. */
  it('coverArtIsNotTheFilm', () => {
    expect(FileInfo.of(info({ codec_name: 'png', width: 3840, height: 2160 }, 8200))?.describe()).toBe('8.2 Mbps')
    expect(FileInfo.of(info({ codec_name: 'mjpeg', width: 1000, height: 1500, disposition: { attached_pic: 1 } }, 8200))?.describe()).toBe('8.2 Mbps')
  })
})
