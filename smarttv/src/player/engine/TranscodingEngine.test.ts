import { describe, expect, it } from 'vitest'
import { defaultAudio, mimeOf, needsTranscoder, soundRefused, type Probe, type ProbedAudio } from './TranscodingEngine'

const sound = (codec: string, isDefault = false): ProbedAudio => ({ language: 'eng', codec, channels: 2, title: null, isDefault })
const file = (audio: ProbedAudio[], video: string | null = 'h264', videoProfile: string | null = 'High'): Probe => ({ durationMs: 60_000, video, videoProfile, audio })

describe('TranscodingEngine', () => {
  it('sends a file through the transcoder for sound Chromium cannot play, or for a choice of tracks', () => {
    expect(needsTranscoder(file([sound('aac')]))).toBe(false)
    expect(needsTranscoder(file([sound('mp3')]))).toBe(false)
    expect(needsTranscoder(file([]))).toBe(false)
    for (const codec of ['ac3', 'eac3', 'dts', 'truehd', 'mp2', 'pcm_s16le']) expect(needsTranscoder(file([sound(codec)]))).toBe(true)
    expect(needsTranscoder(file([sound('aac'), sound('aac')]))).toBe(true)
  })

  it('starts on the track the file marks as default, else its first', () => {
    expect(defaultAudio(file([sound('ac3'), sound('eac3', true)]))).toBe(1)
    expect(defaultAudio(file([sound('ac3'), sound('eac3')]))).toBe(0)
  })

  it('tells a refused sound from other failures (mpegts.js and hls.js words)', () => {
    const mse = (codec: string) => ({ kind: 'decoder' as const, code: 'MediaMSEError', message: `MediaMSEError: Failed to execute 'addSourceBuffer' on 'MediaSource': The type provided ('audio/mp4;codecs=${codec}') is unsupported.` })
    expect(soundRefused(mse('ec-3'))).toBe(true)
    expect(soundRefused(mse('ac-3'))).toBe(true)
    expect(soundRefused({ kind: 'decoder', code: 'bufferAddCodecError', message: 'bufferAddCodecError: Failed to execute \'addSourceBuffer\' on \'MediaSource\': The type provided (\'audio/mp4;codecs="ac-3"\') is unsupported.' })).toBe(true)
    expect(soundRefused({ kind: 'format', code: 'manifestIncompatibleCodecsError', message: 'manifestIncompatibleCodecsError' })).toBe(true)
    expect(soundRefused(mse('mp4a.40.2'))).toBe(false)
    expect(soundRefused({ kind: 'network', code: 'NetworkError', message: 'Exception: connection refused' })).toBe(false)
  })

  it('names the stream for Media Source: the picture as it is, AAC sound', () => {
    expect(mimeOf(file([sound('ac3')]))).toBe('video/mp4; codecs="avc1.640033,mp4a.40.2"')
    expect(mimeOf(file([sound('ac3')], 'hevc', 'Main'))).toBe('video/mp4; codecs="hvc1.1.6.L153.B0,mp4a.40.2"')
    expect(mimeOf(file([sound('ac3')], 'hevc', 'Main 10'))).toBe('video/mp4; codecs="hvc1.2.4.L153.B0,mp4a.40.2"')
    expect(mimeOf(file([sound('ac3')], null, null))).toBe('audio/mp4; codecs="mp4a.40.2"')
  })
})
