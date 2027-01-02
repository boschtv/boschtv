// The desktop app's main-process parts that need no Electron: the provider relay and the sound converter's
// reading of ffmpeg. (The window itself is tested in e2e/desktop.spec.ts.)
import { createServer } from 'node:http'
import { createRequire } from 'node:module'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

const require = createRequire(import.meta.url)
const relay = require('./relay.js')
const transcode = require('./transcode.js')

describe('relay', () => {
  let server
  let base
  beforeAll(async () => {
    // A provider: no CORS headers, a redirect to another address, and the request's headers echoed.
    server = createServer((req, res) => {
      if (req.url === '/moved') {
        res.writeHead(302, { location: '/there?x=1' })
        return res.end()
      }
      res.writeHead(200, { 'content-type': 'application/json', 'x-secret': 'not passed on' })
      res.end(JSON.stringify({ path: req.url, ua: req.headers['user-agent'], range: req.headers.range ?? null }))
    })
    await new Promise((r) => server.listen(0, '127.0.0.1', r))
    base = 'http://127.0.0.1:' + server.address().port
  })
  afterAll(() => new Promise((r) => server.close(r)))

  const ask = (address, init) => relay.handle(new Request(relay.PREFIX + encodeURIComponent(address), init))

  it('passes the answer on with CORS headers, and only the headers on its list', async () => {
    const res = await ask(base + '/api?a=1', { headers: { range: 'bytes=0-9', 'x-user-agent': 'BoschTV test' } })
    expect(res.status).toBe(200)
    expect(res.headers.get('access-control-allow-origin')).toBe('*')
    expect(res.headers.get('content-type')).toBe('application/json')
    expect(res.headers.get('x-secret')).toBeNull()
    expect(await res.json()).toEqual({ path: '/api?a=1', ua: 'BoschTV test', range: 'bytes=0-9' })
  })

  it('keeps a redirect inside the relay', async () => {
    const res = await ask(base + '/moved')
    expect(res.status).toBe(302)
    expect(res.headers.get('location')).toBe(relay.PREFIX + encodeURIComponent(base + '/there?x=1'))
  })

  it('marks an address it could not reach, and refuses what is no web address', async () => {
    const res = await ask('http://127.0.0.1:1/x')
    expect(res.status).toBe(502)
    expect(res.headers.get('x-relay-error')).toBe('1')
    expect((await relay.handle(new Request(relay.PREFIX + encodeURIComponent('file:///etc/hosts')))).status).toBe(400)
    expect(relay.targetOf(relay.PREFIX + 'nonsense')).toBeNull()
  })
})

describe('transcode', () => {
  const probe = [
    "Input #0, matroska,webm, from 'http://provider/film.mkv':",
    '  Duration: 01:52:07.48, start: -0.005000, bitrate: 9311 kb/s',
    '  Stream #0:0: Video: hevc (Main 10), yuv420p10le(tv, bt2020nc/bt2020/smpte2084), 3840x1600, 23.98 fps (default)',
    '  Stream #0:1(eng): Audio: eac3, 48000 Hz, 5.1(side), fltp, 640 kb/s (default)',
    '    Metadata:',
    '      title           : English Atmos',
    '  Stream #0:2(dut): Audio: ac3, 48000 Hz, stereo, fltp, 192 kb/s',
    '  Stream #0:3(und): Audio: dts (DTS-HD MA), 48000 Hz, 7.1, s32p (24 bit)',
    '  Stream #0:4(eng): Subtitle: subrip',
    '  Stream #0:6(dut): Subtitle: ass (default) (forced)',
    '    Metadata:',
    '      title           : Alleen vertaalde borden',
    '  Stream #0:7(eng): Subtitle: hdmv_pgs_subtitle (hearing impaired)',
    '  Stream #0:5: Video: mjpeg (Baseline), yuvj420p, 600x900, 90k tbr (attached pic)',
  ].join('\n')

  it('reads the length, the weight, the picture, and every sound track and subtitle with its language and title', () => {
    expect(transcode.parseProbe(probe)).toEqual({
      durationMs: 6727480,
      kbps: 9311,
      video: 'hevc',
      videoProfile: 'Main 10',
      audio: [
        { language: 'eng', codec: 'eac3', channels: 6, title: 'English Atmos', isDefault: true },
        { language: 'dut', codec: 'ac3', channels: 2, title: null, isDefault: false },
        { language: null, codec: 'dts', channels: 8, title: null, isDefault: false },
      ],
      subtitles: [
        { language: 'eng', codec: 'subrip', title: null, forced: false, hearingImpaired: false, text: true },
        { language: 'dut', codec: 'ass', title: 'Alleen vertaalde borden', forced: true, hearingImpaired: false, text: true },
        { language: 'eng', codec: 'hdmv_pgs_subtitle', title: null, forced: false, hearingImpaired: true, text: false },
      ],
    })
    expect(transcode.parseProbe('http://x: Connection refused')).toEqual({ durationMs: 0, kbps: 0, video: null, videoProfile: null, audio: [], subtitles: [] })
  })

  it('reads where the first picture lies before the asked start', () => {
    expect(transcode.leadIn('#tb 0: 1/1000\n#media_type 0: video\n0,      -1775,      -1695,       40,     6928, 0x68397a5d')).toBe(-1775)
    expect(transcode.leadIn('#tb 0: 1/90000\n0,     -45000,     -42000,     3750,     100, 0x0')).toBe(-500)
    // Not yet both lines; a picture right on the start.
    expect(transcode.leadIn('#tb 0: 1/1000')).toBeNull()
    expect(transcode.leadIn('#tb 0: 1/1000\n0, 20, 60, 40, 9, 0x0')).toBe(0)
  })

  it('copies the picture, makes the chosen sound AAC, and only measures the lead-in when it starts partway in', () => {
    const film = transcode.streamArgs({ url: 'http://p/f.mkv', startMs: 33000, audio: 1, live: false, hevc: true, ua: 'UA' })
    const s = film.join(' ')
    expect(s).toContain('-user_agent UA')
    expect(s).toContain('-noaccurate_seek -ss 33.000 -i http://p/f.mkv')
    expect(s).toContain('-map 0:v:0? -map 0:a:1? -c:v copy -tag:v hvc1 -c:a aac -ac 2')
    expect(s).toContain('-f mp4 -movflags frag_keyframe+empty_moov+default_base_moof pipe:1')
    expect(s).toContain('-f framecrc pipe:2')
    const fromStart = transcode.streamArgs({ url: 'http://p/f.mkv', startMs: 0, audio: 0, live: false, hevc: false }).join(' ')
    expect(fromStart).not.toContain('-ss')
    expect(fromStart).not.toContain('framecrc')
    expect(fromStart).not.toContain('hvc1')
  })

  it("writes the file's subtitles each to a pipe of its own, in the film's time", () => {
    const s = transcode.streamArgs({ url: 'http://p/f.mkv', startMs: 33000, audio: 0, live: false, hevc: false, text: [0, 2] }).join(' ')
    expect(s).toContain('-map 0:s:0 -c:s srt -output_ts_offset 33.000 -flush_packets 1 -f srt pipe:3')
    expect(s).toContain('-map 0:s:2 -c:s srt -output_ts_offset 33.000 -flush_packets 1 -f srt pipe:4')
  })

  it('reads subtitles as they come, in pieces of any size', () => {
    const srt = '1\n00:00:02,006 --> 00:00:05,006\n<i>One</i>\nand two\n\n2\r\n01:00:07,000 --> 01:00:10,500\r\n{\\an8}Top\r\n\r\n3\n01:00:11,000 --> 01:00:12,000\nnot closed yet\n'
    for (const size of [1, 7, 1000]) {
      const lines = []
      const read = transcode.srtReader((l) => lines.push(l))
      for (let i = 0; i < srt.length; i += size) read(srt.slice(i, i + size))
      expect(lines).toEqual([
        { start: 2006, end: 5006, text: '<i>One</i>\nand two' },
        { start: 3607000, end: 3610500, text: '{\\an8}Top' },
      ])
    }
  })
})
