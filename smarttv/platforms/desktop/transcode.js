// Sound the desktop app's Chromium cannot play (Dolby AC-3 and E-AC-3, DTS, TrueHD) made playable: ffmpeg in
// the main process copies the picture as it is and turns only the sound into AAC. The Google TV app does the
// same in software for Bluetooth headphones (the FFmpeg audio decoder).
//
// The page (src/player/engine/TranscodingEngine.ts, through src/platform/desktop.ts) asks:
//   boschtv-relay://transcode/probe?url=…    the file's length and sound tracks, as JSON
//   boschtv-relay://transcode/stream?url=…&start=<ms>&audio=<n>&live=0|1&id=…&hevc=0|1
//       a film: fragmented MP4 from <start>; a channel (live=1): MPEG-TS. Ends, and ffmpeg with it, when the page
//       stops reading.
//   boschtv-relay://transcode/start?id=…     where the picture of stream <id> really starts, as JSON: ffmpeg can
//       only start a copied picture on a keyframe, up to a few seconds before <start>, and the page's clock (and
//       with it the subtitles) must know by how much.

'use strict'

const { spawn } = require('node:child_process')
const { Readable } = require('node:stream')

/** The ffmpeg program main.js gives ([useFfmpeg]); while developing, ffmpeg-static's. */
let program = null

/** The packaged app carries its own platform's ffmpeg among its resources (scripts/package.mjs). */
function useFfmpeg(file) {
  program = file
}

function ffmpegPath() {
  if (program === null) program = require('ffmpeg-static')
  return program
}

/**
 * Where each stream's picture starts, in ms of the film, by the id the page gave it. The page may ask before
 * its video element has asked for the stream itself: whichever comes first makes the entry.
 */
const starts = new Map()

function startEntry(id) {
  let entry = starts.get(id)
  if (!entry) {
    let settle
    const promise = new Promise((r) => (settle = r))
    entry = { promise, settle }
    starts.set(id, entry)
    setTimeout(() => starts.delete(id), 120000)
  }
  return entry
}

function input(url, ua) {
  const a = []
  if (/^https?:/i.test(url)) a.push('-user_agent', ua || 'BoschTV', '-reconnect', '1', '-reconnect_on_network_error', '1', '-reconnect_delay_max', '4')
  return a
}

/** ffmpeg's arguments for one stream. */
function streamArgs(o) {
  const a = ['-hide_banner', '-loglevel', 'error', '-nostdin'].concat(input(o.url, o.ua))
  // A channel: started on half a second of it rather than five (ffmpeg's default), as a zap should be quick.
  if (o.live) a.push('-analyzeduration', '500000', '-probesize', '500000', '-fflags', '+nobuffer')
  // The sound from the same keyframe as the picture (not from <start> exactly): a stream whose sound starts
  // later than its picture stalls Chromium.
  if (!o.live && o.startMs > 0) a.push('-noaccurate_seek', '-ss', (o.startMs / 1000).toFixed(3))
  a.push('-i', o.url, '-map', '0:v:0?', '-map', '0:a:' + o.audio + '?', '-c:v', 'copy')
  // HEVC in MP4 as Apple's and Chromium's players expect it.
  if (o.hevc && !o.live) a.push('-tag:v', 'hvc1')
  // Stereo: what a computer's speakers and headphones play; a 5.1 track is mixed down by ffmpeg.
  a.push('-c:a', 'aac', '-ac', '2', '-b:a', '192k', '-sn', '-dn')
  // A channel: each piece passed on as soon as it is made (no mux delay, no write buffer).
  if (o.live) return a.concat(['-muxdelay', '0', '-muxpreload', '0', '-flush_packets', '1', '-f', 'mpegts', 'pipe:1'])
  // A film: fragmented MP4, which a video element plays as it comes.
  a.push('-f', 'mp4', '-movflags', 'frag_keyframe+empty_moov+default_base_moof', 'pipe:1')
  // From partway in, a second, tiny output: the first picture's time, which stays negative there (the lead-in
  // before <start>), so the page knows it.
  if (o.startMs > 0) a.push('-map', '0:v:0', '-c', 'copy', '-frames:v', '1', '-f', 'framecrc', 'pipe:2')
  return a
}

/**
 * The lead-in from ffmpeg's framecrc lines ("#tb 0: 1/1000", then "0,  -1695,  -1775, …"): the first picture's
 * time relative to the asked start, in ms (0 or less). Null until both lines are there.
 */
function leadIn(text) {
  const tb = /^#tb 0: (\d+)\/(\d+)/m.exec(text)
  const first = /^0,\s*(-?\d+),\s*(-?\d+),/m.exec(text)
  if (!tb || !first) return null
  return Math.min(0, Math.round((Number(first[1]) * Number(tb[1]) * 1000) / Number(tb[2])))
}

/** "…, 48000 Hz, 5.1(side), fltp, …" -> 6. */
function channels(text) {
  if (/, mono\b/.test(text)) return 1
  if (/, stereo\b/.test(text)) return 2
  const layout = /, (\d+)\.(\d)(?:\([a-z]+\))?,/.exec(text)
  if (layout) return Number(layout[1]) + Number(layout[2])
  const count = /, (\d+) channels/.exec(text)
  return count ? Number(count[1]) : null
}

/** What `ffmpeg -i` prints about a file -> its length and sound tracks. */
function parseProbe(text) {
  const d = /Duration: (\d+):(\d\d):(\d\d(?:\.\d+)?)/.exec(text)
  const durationMs = d ? Math.round(((Number(d[1]) * 60 + Number(d[2])) * 60 + Number(d[3])) * 1000) : 0
  const audio = []
  let video = null
  let videoProfile = null
  const lines = text.split(/\r?\n/)
  for (let i = 0; i < lines.length; i++) {
    const s = /^\s*Stream #0:\d+(?:\[[^\]]*\])?(?:\(([a-z]{2,3})\))?: (Video|Audio): ([a-z0-9_]+)([^\n]*)/i.exec(lines[i])
    if (!s) continue
    if (s[2] === 'Video') {
      // The first picture that is not a cover image ("(attached pic)").
      if (video === null && !/attached pic/.test(s[4])) {
        video = s[3]
        const profile = /^ \(([^)]+)\)/.exec(s[4])
        videoProfile = profile ? profile[1] : null
      }
      continue
    }
    // The track's title, if the file names it, is in the metadata lines under it.
    let title = null
    for (let j = i + 1; j < lines.length && !/^\s*Stream #/.test(lines[j]); j++) {
      const t = /^\s+title\s*:\s*(.+)$/.exec(lines[j])
      if (t) title = t[1].trim()
    }
    audio.push({ language: s[1] && s[1] !== 'und' ? s[1] : null, codec: s[3], channels: channels(s[4]), title, isDefault: /\(default\)/.test(s[4]) })
  }
  return { durationMs, video, videoProfile, audio }
}

function json(value, status) {
  return new Response(JSON.stringify(value), { status: status || 200, headers: { 'content-type': 'application/json', 'access-control-allow-origin': '*' } })
}

/** Answers by address: a film opened again, or resumed, is not read twice. */
const probes = new Map()

function probe(url, ua) {
  const known = probes.get(url)
  if (known) return Promise.resolve(json(known))
  return new Promise((resolve) => {
    const p = spawn(ffmpegPath(), ['-hide_banner', '-nostdin'].concat(input(url, ua), ['-i', url]), { stdio: ['ignore', 'ignore', 'pipe'] })
    let text = ''
    p.stderr.on('data', (d) => {
      text += d
    })
    p.on('error', (e) => resolve(json({ error: String(e && e.message) }, 502)))
    // `ffmpeg -i` with no output ends with an error by design, after printing what it found.
    p.on('close', () => {
      const found = parseProbe(text)
      if (found.durationMs > 0) {
        if (probes.size >= 50) probes.delete(probes.keys().next().value)
        probes.set(url, found)
      }
      resolve(json(found))
    })
  })
}

function stream(params, ua, signal) {
  const o = {
    url: params.get('url') || '',
    startMs: Math.max(0, Number(params.get('start')) || 0),
    audio: Math.max(0, Number(params.get('audio')) || 0),
    live: params.get('live') === '1',
    hevc: params.get('hevc') === '1',
    ua,
  }
  if (!/^https?:/i.test(o.url)) return json({ error: 'The url parameter must be an http or https address.' }, 400)
  const id = params.get('id') || ''
  const p = spawn(ffmpegPath(), streamArgs(o), { stdio: ['ignore', 'pipe', 'pipe'] })
  let errors = ''
  if (id && !o.live) {
    let settle = startEntry(id).settle
    const done = (ms) => {
      if (settle) settle(ms)
      settle = null
    }
    if (o.startMs <= 0) done(0)
    p.stderr.on('data', (d) => {
      errors += d
      const lead = leadIn(errors)
      if (lead !== null) done(o.startMs + lead)
    })
    p.on('close', () => done(o.startMs))
  } else {
    p.stderr.on('data', (d) => {
      errors += d
    })
  }
  // The page stopped reading (another channel, a seek, the player closed): ffmpeg goes, and with it the connection
  // to the provider. Lines that allow one stream at a time depend on that.
  p.stdout.on('close', () => p.kill('SIGKILL'))
  if (signal) signal.addEventListener('abort', () => p.kill('SIGKILL'))
  return new Response(Readable.toWeb(p.stdout), {
    headers: { 'content-type': o.live ? 'video/mp2t' : 'video/mp4', 'access-control-allow-origin': '*', 'cache-control': 'no-store' },
  })
}

async function startOf(id) {
  if (!id) return json({ error: 'no id' }, 400)
  const ms = await Promise.race([startEntry(id).promise, new Promise((r) => setTimeout(() => r(null), 20000))])
  return ms === null ? json({ error: 'no picture yet' }, 504) : json({ startMs: ms })
}

/** One request of the page for boschtv-relay://transcode/…. */
function handle(request) {
  const url = new URL(request.url)
  const ua = request.headers.get('x-user-agent') || request.headers.get('user-agent') || 'BoschTV'
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' } })
  if (url.pathname === '/probe') return probe(url.searchParams.get('url') || '', ua)
  if (url.pathname === '/stream') return stream(url.searchParams, ua, request.signal)
  if (url.pathname === '/start') return startOf(url.searchParams.get('id') || '')
  return json({ error: 'not found' }, 404)
}

module.exports = { handle, useFfmpeg, streamArgs, leadIn, parseProbe }
