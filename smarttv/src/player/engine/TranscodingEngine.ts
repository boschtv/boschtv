/**
 * The desktop app's engine: MseEngine, plus films whose sound Chromium cannot play (Dolby AC-3 and E-AC-3, DTS,
 * TrueHD), that hold more than one sound track, or that have subtitles of their own. Those play through the app's own ffmpeg
 * (platforms/desktop/transcode.js): the picture as it is, the chosen sound track as AAC, as fragmented MP4 that
 * is fed to the element through Media Source Extensions (as hls.js does). Chromium plays only a file's first
 * sound track and cannot switch, so this is also how the viewer's language is chosen, as on Google TV. Nor does it
 * read a file's subtitles: the same ffmpeg sends those as text along with the picture, and the page draws them.
 *
 * The element's time is the film's: a seek inside what is loaded is the element's own, exact as Media3's; one
 * outside it, or another sound track, starts the stream again from there.
 *
 * Live channels play as in MseEngine; one whose sound Chromium refuses plays again through ffmpeg, as MPEG-TS
 * with AAC sound (mpegts.js plays that).
 */
import { MseEngine } from './MseEngine'
import type { Html5Options } from './Html5Engine'
import { assTop, cleanCueText } from './Cues'
import { containerOf, forcedLabel, language, sdhLabel, track, type Capabilities, type Cue, type MediaItem, type PlayerError, type TrackType, type Tracks } from './Engine'

export interface ProbedAudio {
  language: string | null
  codec: string
  channels: number | null
  title: string | null
  isDefault: boolean
}

export interface ProbedText {
  language: string | null
  codec: string
  title: string | null
  forced: boolean
  hearingImpaired: boolean
  /** False: pictures (PGS, VobSub), which are not drawn here. */
  text: boolean
}

/** What a file holds, as ffmpeg reads it. */
export interface Probe {
  durationMs: number
  /** The whole file's weight, kbit/s; 0 when unknown. */
  kbps?: number
  /** "h264", "hevc", "av1"; null for sound only. */
  video: string | null
  /** "High", "Main 10". */
  videoProfile?: string | null
  audio: ProbedAudio[]
  subtitles?: ProbedText[]
}

/** One line of a file's subtitles; [track]: its place in [Probe.subtitles], times in ms of the film. */
export interface TextLine {
  track: number
  start: number
  end: number
  text: string
}

/** The service that makes a file's sound playable: in the desktop app, its main process (platform/desktop.ts). */
export interface Transcoder {
  /** What the file at [url] holds; null when that could not be told (it plays as it is then). */
  probe(url: string): Promise<Probe | null>
  /**
   * The address of the file from [startMs] on, with sound track [audio] as AAC; [live]: a channel, as MPEG-TS.
   * [text]: the subtitles whose lines [textUrl] gives.
   */
  streamUrl(o: { url: string; startMs: number; audio: number; id: string; hevc: boolean; live?: boolean; text?: readonly number[] }): string
  /** Where the subtitle lines of stream [id] come in, a [TextLine] as JSON on each line. */
  textUrl(id: string): string
  /** Where stream [id]'s picture starts in the film (a keyframe up to a few seconds before its start), in ms. */
  startOf(id: string): Promise<number | null>
}

export interface TranscodingOptions extends Html5Options {
  transcoder?: Transcoder | null
}

/** Sound Chromium plays itself (measured on Electron 45). */
const PLAYABLE = ['aac', 'mp3', 'opus', 'flac', 'vorbis']

/** The places of the subtitles that are text, which the transcoder passes on. */
export function textTracks(p: Probe): number[] {
  const out: number[] = []
  p.subtitles?.forEach((s, i) => s.text && out.push(i))
  return out
}

/**
 * A file that plays through the transcoder: sound Chromium cannot play, more than one track to choose from, or
 * subtitles of its own.
 */
export function needsTranscoder(p: Probe): boolean {
  // Only a picture the stream can carry (mimeOf): any other plays as it is, without its subtitles.
  if (p.audio.length > 0 && textTracks(p).length > 0 && (p.video === null || ['h264', 'hevc', 'av1'].indexOf(p.video) >= 0)) return true
  return p.audio.length > 1 || p.audio.some((a) => PLAYABLE.indexOf(a.codec) < 0)
}

/** Chromium refused a stream's sound (Dolby, DTS): mpegts.js's and hls.js's error when they add it. */
export function soundRefused(e: PlayerError): boolean {
  return /codecs="?'?(ac-3|ec-3|dtsc|dtse|dtsh|dtsl|mp4a\.a[56])/i.test(e.message) || /manifestIncompatibleCodecs/.test(e.code ?? '')
}

/** The track a file marks as its default, else its first. */
export function defaultAudio(p: Probe): number {
  const i = p.audio.findIndex((a) => a.isDefault)
  return i >= 0 ? i : 0
}

/**
 * The Media Source type of the transcoder's stream. The picture's codec string only has to name a decoder that
 * plays it: Chromium configures it from the stream's own header.
 */
export function mimeOf(p: Probe): string {
  const sound = 'mp4a.40.2'
  if (p.video === null) return `audio/mp4; codecs="${sound}"`
  const tenBit = /10/.test(p.videoProfile ?? '')
  const picture = p.video === 'hevc' ? (tenBit ? 'hvc1.2.4.L153.B0' : 'hvc1.1.6.L153.B0') : p.video === 'av1' ? (tenBit ? 'av01.0.13M.10' : 'av01.0.13M.08') : 'avc1.640033'
  return `video/mp4; codecs="${picture},${sound}"`
}

/**
 * The lines of a file's subtitles that came in so far, by track. A stream opened again from an earlier point sends
 * lines once more: those are not kept twice.
 */
export class TextLines {
  private readonly tracks = new Map<number, TextLine[]>()

  add(l: TextLine): void {
    let list = this.tracks.get(l.track)
    if (!list) this.tracks.set(l.track, (list = []))
    // In order of start; nearly always at the end.
    let i = list.length
    while (i > 0 && list[i - 1]!.start > l.start) i--
    // The same line once more, give or take the rounding of another start.
    const same = (x: TextLine | undefined) => x !== undefined && x.text === l.text && Math.abs(x.start - l.start) < 50
    for (let j = i - 1; j >= 0 && l.start - list[j]!.start < 50; j--) if (same(list[j])) return
    for (let j = i; j < list.length && list[j]!.start - l.start < 50; j++) if (same(list[j])) return
    list.splice(i, 0, l)
  }

  /** What [track] shows at [positionMs]. */
  at(track: number, positionMs: number): Cue[] {
    const out: Cue[] = []
    for (const l of this.tracks.get(track) ?? []) {
      if (l.start > positionMs) break
      if (positionMs < l.end) out.push({ text: cleanCueText(l.text).replace(/\{\\[^}]*\}/g, ''), top: assTop(l.text) })
    }
    return out
  }
}

/** How often the subtitle on screen is looked up, ms. */
const TEXT_MS = 100

/** Loaded ahead before the stream is read no further (the transcoder, and the provider's connection, wait then). */
const AHEAD_S = 60
/** Kept behind the playhead, so a short seek back plays at once; older pictures go. */
const BEHIND_S = 30

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms))

/** One stream of the transcoder appended to the source buffer, until it ends or is stopped. */
class Feed {
  stopped = false
  private readonly abort = new AbortController()

  constructor(
    private readonly video: HTMLVideoElement,
    private readonly buffer: SourceBuffer,
    private readonly onBytes: (n: number) => void,
  ) {}

  stop(): void {
    this.stopped = true
    this.abort.abort()
  }

  /** Drops what the stream before loaded, and anything it was half-way appending. */
  async clear(): Promise<void> {
    const b = this.buffer
    try {
      b.abort()
    } catch {
      // A source that ended (the whole film was loaded) has nothing being appended; remove opens it again.
    }
    if (b.buffered.length > 0) {
      b.remove(0, Infinity)
      await this.idle()
    }
  }

  /**
   * Appends the stream at [url], its times moved to the film's by [offset] (seconds, known once the transcoder
   * has read the first picture). 'end' when the stream ended, 'stopped' when stopped; throws when it failed.
   */
  async run(url: string, offset: Promise<number>): Promise<'end' | 'stopped'> {
    const res = await fetch(url, { signal: this.abort.signal })
    if (!res.ok || !res.body) throw new Error('HTTP ' + res.status)
    const reader = (res.body as ReadableStream<Uint8Array<ArrayBuffer>>).getReader()
    let first = true
    try {
      for (;;) {
        // Enough loaded ahead: the stream waits (and with it ffmpeg and the provider's connection).
        while (!this.stopped && this.ahead() > AHEAD_S) await sleep(500)
        if (this.stopped) return 'stopped'
        const { done, value } = await reader.read()
        if (this.stopped) return 'stopped'
        if (done) return 'end'
        if (first) {
          first = false
          const seconds = await offset
          if (this.stopped) return 'stopped'
          await this.idle()
          this.buffer.timestampOffset = seconds
        }
        await this.append(value)
        if (this.stopped) return 'stopped'
        this.onBytes(value.byteLength)
        if (this.video.currentTime - this.firstLoaded() > BEHIND_S + 30) await this.evict()
      }
    } finally {
      reader.cancel().catch(() => {})
    }
  }

  private async append(data: Uint8Array<ArrayBuffer>): Promise<void> {
    for (let tries = 0; ; tries++) {
      await this.idle()
      if (this.stopped) return
      try {
        this.buffer.appendBuffer(data)
        await this.idle()
        return
      } catch (e) {
        if ((e as { name?: string }).name !== 'QuotaExceededError' || tries > 30) throw e
        // Full: what lies well behind the playhead goes, or playing uses some up meanwhile.
        if (!(await this.evict())) await sleep(1000)
      }
    }
  }

  idle(): Promise<void> {
    const b = this.buffer
    if (!b.updating) return Promise.resolve()
    return new Promise((r) => b.addEventListener('updateend', () => r(), { once: true }))
  }

  /** Seconds loaded ahead of the playhead. */
  private ahead(): number {
    const t = this.video.currentTime
    const b = this.buffer.buffered
    for (let i = 0; i < b.length; i++) if (b.start(i) <= t + 0.5 && b.end(i) >= t) return b.end(i) - t
    return 0
  }

  private firstLoaded(): number {
    const b = this.buffer.buffered
    return b.length > 0 ? b.start(0) : this.video.currentTime
  }

  private async evict(): Promise<boolean> {
    const from = this.firstLoaded()
    const to = this.video.currentTime - BEHIND_S
    if (to - from < 1) return false
    await this.idle()
    if (this.stopped) return false
    this.buffer.remove(from, to)
    await this.idle()
    return true
  }
}

let streams = 0

/** Channels whose sound Chromium refused, by address: the next time they go to the transcoder at once. */
const refusedSound = new Set<string>()

export class TranscodingEngine extends MseEngine {
  readonly name: string = 'transcoding'
  private readonly transcoder: Transcoder | null
  /** What the file holds, while it plays through the transcoder; null while it plays as it is. */
  private probed: Probe | null = null
  /** Asking what the file holds: a seek meanwhile only moves the start. */
  private deciding = false
  /** Where the next stream starts, in ms of the film. */
  private startMs = 0
  private audio = 0
  private source: MediaSource | null = null
  private buffer: SourceBuffer | null = null
  private feed: Feed | null = null
  private appended = 0
  /** The live stream plays through the transcoder: Chromium refused its sound. */
  private liveSound = false
  /** The file's own subtitles: what came in, which track shows, and the connection they come over. */
  private lines = new TextLines()
  private textAt: number | null = null
  private textFeed: AbortController | null = null
  private textTimer: ReturnType<typeof setInterval> | null = null

  constructor(options: TranscodingOptions = {}, video?: HTMLVideoElement) {
    super(options, video)
    this.transcoder = options.transcoder ?? null
  }

  protected makeCapabilities(options: TranscodingOptions): Capabilities {
    const c = super.makeCapabilities(options)
    // A file with more than one sound track, or with subtitles, plays through the transcoder, where every one can be chosen.
    return options.transcoder ? { ...c, audioSwitch: ['hls', 'mp4', 'mkv', 'other'], embeddedText: ['hls', 'mp4', 'mkv', 'other'] } : c
  }

  prepare(): void {
    // A new stream: nothing of the last one carries over (unload, which super.prepare calls first, keys on probed)
    // but the place in the film.
    this.startMs = this.mediaItem?.live ? 0 : this.currentPosition
    this.probed = null
    this.deciding = false
    this.appended = 0
    this.liveSound = false
    this.lines = new TextLines()
    this.textAt = null
    this.fromFile = {}
    super.prepare()
  }

  protected load(item: MediaItem, generation: number): void {
    const kind = containerOf(item)
    const transcoder = this.transcoder
    if (transcoder && item.live && refusedSound.has(item.uri)) this.liveSound = true
    if (transcoder && this.liveSound) {
      // MseEngine plays the transcoder's MPEG-TS with mpegts.js; the item itself (and its address, for the
      // checks after a failure) stays the provider's.
      const id = 'tx' + ++streams + '-' + Date.now().toString(36)
      return super.load({ ...item, container: 'ts', uri: transcoder.streamUrl({ url: item.uri, startMs: 0, audio: 0, id, hevc: false, live: true }) }, generation)
    }
    if (!transcoder || item.live || kind === 'hls' || kind === 'ts' || typeof MediaSource === 'undefined') return super.load(item, generation)
    // Opened again after a failure (Html5Engine's retries): where it was.
    if (this.probed) return this.attach(this.startMs)
    this.deciding = true
    transcoder
      .probe(item.uri)
      .catch(() => null)
      .then((p) => {
        if (generation !== this.generation || !this.prepared) return
        this.deciding = false
        if (p) this.fromFile = { ...(p.video ? { codec: p.video } : null), ...(p.kbps ? { fileBitrate: p.kbps * 1000 } : null) }
        if (!p || !needsTranscoder(p) || !MediaSource.isTypeSupported(mimeOf(p))) return super.load(item, generation)
        this.probed = p
        this.audio = defaultAudio(p)
        this.attach(this.startMs)
        this.refreshTracks()
      })
  }

  /** A media source on the element, and the stream into it from [at] (ms) once it is open. */
  private attach(at: number): void {
    const p = this.probed
    if (!p) return
    const source = new MediaSource()
    const address = URL.createObjectURL(source)
    this.source = source
    this.startMs = at
    // After a retry the chosen subtitles go on.
    if (this.textAt !== null) this.showText()
    source.addEventListener(
      'sourceopen',
      () => {
        URL.revokeObjectURL(address)
        if (source !== this.source) return
        try {
          if (p.durationMs > 0) source.duration = p.durationMs / 1000
          this.buffer = source.addSourceBuffer(mimeOf(p))
        } catch (e) {
          this.failWith({ kind: 'format', message: String(e), code: 'TRANSCODE_TYPE' }, false)
          return
        }
        this.stream(this.startMs)
      },
      { once: true },
    )
    const v = this.video
    v.src = address
    // Html5Engine moves the element there once the stream's first picture is in.
    if (at > 0) super.seekTo(at)
    if (this.playWhenReady) void (v.play() as Promise<void> | undefined)?.catch?.(() => {})
  }

  /** The transcoder's stream from [at] (ms) into the source buffer, in place of the one before. */
  private stream(at: number): void {
    const item = this.item
    const p = this.probed
    const buffer = this.buffer
    const transcoder = this.transcoder
    if (!item || !p || !buffer || !transcoder) return
    this.feed?.stop()
    const feed = new Feed(this.video, buffer, (n) => (this.appended += n))
    this.feed = feed
    this.startMs = at
    const id = 'tx' + ++streams + '-' + Date.now().toString(36)
    const url = transcoder.streamUrl({ url: item.uri, startMs: at, audio: this.audio, id, hevc: p.video === 'hevc', text: textTracks(p) })
    this.readText(textTracks(p).length > 0 ? transcoder.textUrl(id) : null)
    // The stream's times start at 0 at its first picture: moved to where that picture is in the film.
    const offset = at > 0 ? transcoder.startOf(id).then((ms) => (ms ?? at) / 1000) : Promise.resolve(0)
    const gen = this.generation
    const current = () => !feed.stopped && feed === this.feed && gen === this.generation && this.prepared
    void (async () => {
      try {
        await feed.clear()
        if (!current()) return
        const how = await feed.run(url, offset)
        if (how === 'stopped' || !current()) return
        const b = buffer.buffered
        const loadedTo = b.length > 0 ? b.end(b.length - 1) : 0
        if (p.durationMs <= 0 || loadedTo >= p.durationMs / 1000 - 10) {
          // The film is loaded to its end: the element plays to it and ends.
          await feed.idle()
          if (current() && this.source && this.source.readyState === 'open') this.source.endOfStream()
        } else this.failWith({ kind: 'network', message: 'The stream ended early', code: 'ENDED_EARLY' })
      } catch (e) {
        if (current()) this.failWith({ kind: 'network', message: String(e), code: 'TRANSCODE_STREAM' })
      }
    })()
  }

  /** Takes in the lines at [url] as they come, in place of the stream's before; null: only stops that. */
  private readText(url: string | null): void {
    this.textFeed?.abort()
    this.textFeed = null
    if (url === null) return
    const feed = new AbortController()
    this.textFeed = feed
    const lines = this.lines
    void (async () => {
      try {
        const res = await fetch(url, { signal: feed.signal })
        if (!res.ok || !res.body) return
        const reader = res.body.getReader()
        const decoder = new TextDecoder()
        let rest = ''
        for (;;) {
          const { done, value } = await reader.read()
          if (done || feed.signal.aborted) return
          const parts = (rest + decoder.decode(value, { stream: true })).split('\n')
          rest = parts.pop() ?? ''
          for (const part of parts) if (part) lines.add(JSON.parse(part) as TextLine)
        }
      } catch (_ignored) {
        // Stopped, or cut off: the film plays on, and a next stream brings its own lines.
      }
    })()
  }

  /** Keeps [cues] at what the chosen track shows now. */
  private showText(): void {
    if (this.textTimer !== null) clearInterval(this.textTimer)
    this.textTimer = null
    const draw = () => {
      const now = this.textAt === null || !this.prepared ? [] : this.lines.at(this.textAt, this.currentPosition)
      const old = this.f.cues.value
      if (now.length !== old.length || now.some((c, i) => c.text !== old[i]!.text || c.top !== old[i]!.top)) this.f.cues.value = now
    }
    draw()
    if (this.textAt !== null) this.textTimer = setInterval(draw, TEXT_MS)
  }

  protected failWith(e: PlayerError, retry = true): void {
    const item = this.item
    if (item && item.live && this.transcoder && !this.liveSound && this.prepared && soundRefused(e)) {
      // The channel again through the transcoder, once the stream that is open now (and with it the provider's
      // connection) is closed.
      this.liveSound = true
      refusedSound.add(item.uri)
      const gen = ++this.generation
      this.unload()
      this.load(item, gen)
      return
    }
    super.failWith(e, retry)
  }

  protected unload(): void {
    // Kept for a retry after a failure, which opens the stream again where it was.
    if (this.probed && this.video.readyState >= 1) this.startMs = this.currentPosition
    this.feed?.stop()
    this.feed = null
    this.readText(null)
    if (this.textTimer !== null) clearInterval(this.textTimer)
    this.textTimer = null
    this.buffer = null
    this.source = null
    super.unload()
  }

  seekTo(positionMs: number): void {
    const p = this.probed
    if (this.deciding) this.startMs = Math.max(0, positionMs)
    if (!p || !this.prepared) return super.seekTo(positionMs)
    const at = Math.max(0, p.durationMs > 0 ? Math.min(positionMs, p.durationMs - 1000) : positionMs)
    // Not loaded there: the stream again from there; the element waits for it.
    if (!this.loaded(at)) {
      if (this.buffer) this.stream(at)
      else this.startMs = at
    }
    super.seekTo(at)
  }

  /** [positionMs] lies in what the element has loaded. */
  private loaded(positionMs: number): boolean {
    const t = positionMs / 1000
    const b = this.buffer?.buffered
    if (!b) return false
    for (let i = 0; i < b.length; i++) if (b.start(i) <= t && t < b.end(i) - 1) return true
    return false
  }

  protected loadedBytes(): number | null {
    return this.probed ? this.appended : super.loadedBytes()
  }

  protected readTracks(): Tracks {
    const base = super.readTracks()
    const p = this.probed
    if (!p) return base
    const audio = p.audio.map((a, i) =>
      track('audio', 'tx:' + i, { language: language(a.language), label: a.title, codec: a.codec, channels: a.channels, selected: i === this.audio, hearingImpaired: sdhLabel(a.title) }),
    )
    const text = (p.subtitles ?? []).map((s, i) =>
      track('text', 'tx:' + i, {
        language: language(s.language),
        label: s.title,
        codec: s.codec,
        selected: i === this.textAt,
        supported: s.text,
        forced: s.forced || forcedLabel(s.title),
        hearingImpaired: s.hearingImpaired || sdhLabel(s.title),
      }),
    )
    return { ...base, audio, text }
  }

  selectTrack(type: TrackType, id: string | null): void {
    const p = this.probed
    if (p && type === 'audio' && id !== null && id.indexOf('tx:') === 0) {
      const n = Number(id.slice(3))
      if (n === this.audio || !p.audio[n]) return
      this.audio = n
      this.refreshTracks()
      // The other track from where it is (a stream not open yet starts with it).
      if (this.buffer && this.prepared && this.video.readyState >= 1) {
        const at = this.currentPosition
        this.stream(at)
        super.seekTo(at)
      }
      return
    }
    if (p && type === 'text') {
      const n = id !== null && id.indexOf('tx:') === 0 ? Number(id.slice(3)) : null
      this.textAt = n !== null && p.subtitles?.[n]?.text ? n : null
      this.showText()
      this.refreshTracks()
      return
    }
    super.selectTrack(type, id)
  }
}
