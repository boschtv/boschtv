import { describe, expect, it } from 'vitest'
import { defaultAudio, mimeOf, needsTranscoder, soundRefused, TextLines, textTracks, type Probe, type ProbedAudio, type ProbedText } from './TranscodingEngine'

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

  it('sends a file with subtitles of its own through it too, for those that are text', () => {
    const sub = (codec: string, text: boolean): ProbedText => ({ language: 'dut', codec, title: null, forced: false, hearingImpaired: false, text })
    const srt = { ...file([sound('aac')]), subtitles: [sub('hdmv_pgs_subtitle', false), sub('subrip', true)] }
    expect(textTracks(srt)).toEqual([1])
    expect(needsTranscoder(srt)).toBe(true)
    expect(needsTranscoder({ ...srt, subtitles: [sub('hdmv_pgs_subtitle', false)] })).toBe(false)
    expect(needsTranscoder({ ...srt, video: 'vp9' })).toBe(false)
  })

  it('shows the lines of a track at their time, and keeps a line that comes again only once', () => {
    const lines = new TextLines()
    const line = (track: number, start: number, end: number, text: string) => lines.add({ track, start, end, text })
    line(0, 10_000, 12_000, 'later')
    line(0, 2000, 5000, '{\\an8}<i>top</i>')
    line(0, 2001, 5001, '{\\an8}<i>top</i>')
    line(0, 4000, 6000, 'two at once')
    line(1, 2000, 5000, 'other')
    expect(lines.at(0, 1999)).toEqual([])
    expect(lines.at(0, 2500)).toEqual([{ text: '<i>top</i>', top: true }])
    expect(lines.at(0, 4500)).toEqual([{ text: '<i>top</i>', top: true }, { text: 'two at once', top: false }])
    expect(lines.at(0, 6000)).toEqual([])
    expect(lines.at(0, 10_000)).toEqual([{ text: 'later', top: false }])
    expect(lines.at(2, 2500)).toEqual([])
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
