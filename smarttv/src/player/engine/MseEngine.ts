/**
 * The engine of the desktop-browser build (development, the automatic tests, the TV simulators). A desktop
 * browser plays MP4 (and most MKV) in a plain <video>, but neither HLS nor MPEG-TS: those go through
 * hls.js and mpegts.js, which unpack the stream in JavaScript and feed the browser's Media Source
 * Extensions. Everything else (state, tracks, subtitles, the picture) is Html5Engine's.
 *
 * The two libraries are loaded only in the web and desktop builds (Electron's Chromium is a desktop browser): a TV
 * build never carries them, its own engine plays HLS and MPEG-TS itself. Note for TVs: MSE plays at most Full HD on
 * Samsung and does not pass Dolby sound, so it is no fallback there (AVPLAY.md section 7).
 */
import type Hls from 'hls.js'
import type { ErrorData, HlsConfig } from 'hls.js'
import type Mpegts from 'mpegts.js'
import { Html5Engine, type Html5Options } from './Html5Engine'
import { containerOf, language, track, type Capabilities, type MediaItem, type PlayerError, type Track, type TrackType, type Tracks } from './Engine'

type HlsClass = typeof Hls
type MpegtsLib = typeof Mpegts

/** The two libraries, once loaded. Kept for the life of the page. */
let libs: Promise<{ Hls: HlsClass; mpegts: MpegtsLib }> | null = null

function loadLibs(): Promise<{ Hls: HlsClass; mpegts: MpegtsLib }> {
  if (__PLATFORM__ !== 'web' && __PLATFORM__ !== 'desktop' && __PLATFORM__ !== 'phone') return Promise.reject(new Error('hls.js and mpegts.js are only in the web, desktop and phone builds'))
  if (!libs) {
    libs = Promise.all([import('hls.js'), import('mpegts.js')]).then(([h, m]) => ({
      Hls: h.default,
      mpegts: (m as unknown as { default: MpegtsLib }).default ?? (m as unknown as MpegtsLib),
    }))
  }
  return libs
}

export const SPEEDS = [1, 1.25, 1.5, 1.75, 2]

export class MseEngine extends Html5Engine {
  readonly name: string = 'mse'
  private hls: Hls | null = null
  private ts: Mpegts.Player | null = null
  private recoveredMedia = false
  private bytes = 0
  /** Read once from the stream by mpegts.js (an MPEG-TS stream has one sound and one picture here). */
  private tsInfo: Mpegts.MSEPlayerMediaInfo | null = null
  private tsFrames: number | null = null

  constructor(options: Html5Options = {}, video?: HTMLVideoElement) {
    super(options, video)
  }

  protected makeCapabilities(options: Html5Options): Capabilities {
    const v = this.video
    const fileTracks = !!(v as { audioTracks?: unknown }).audioTracks
    return {
      // Chrome keeps the pitch at other speeds; Dolby sound does not play here at all.
      speeds: options.speeds ?? SPEEDS,
      audioSwitch: fileTracks ? ['hls', 'mp4', 'mkv', 'other'] : ['hls'],
      embeddedText: ['hls'],
      bitmapSubtitles: false,
      twoVideos: true,
      videoOff: false,
      volume: true,
      pictureModes: ['fit', 'wide', 'standard', 'fill', 'zoom'],
      frameRate: typeof (v as { requestVideoFrameCallback?: unknown }).requestVideoFrameCallback === 'function',
      rectangle: true,
    }
  }

  protected load(item: MediaItem, generation: number): void {
    const kind = containerOf(item)
    if (kind !== 'hls' && kind !== 'ts') return super.load(item, generation)
    this.recoveredMedia = false
    this.bytes = 0
    this.tsInfo = null
    this.tsFrames = null
    loadLibs()
      .then(({ Hls, mpegts }) => {
        if (generation !== this.generation || !this.prepared) return
        if (kind === 'hls') {
          if (Hls.isSupported()) this.loadHls(Hls, item)
          else super.load(item, generation)
        } else if (mpegts.isSupported()) this.loadTs(mpegts, item)
        else this.failWith({ kind: 'format', message: 'MPEG-TS needs Media Source Extensions', code: 'NO_MSE' })
      })
      .catch((e: unknown) => {
        if (generation === this.generation) this.failWith({ kind: 'unknown', message: String(e), code: 'LIB_LOAD' })
      })
  }

  private loadHls(Hls: HlsClass, item: MediaItem): void {
    const start = item.startPositionMs ?? 0
    const config: Partial<HlsConfig> = {
      // A provider's playlist and pieces are plain HTTP without CORS: each request goes through the proxy.
      xhrSetup: (xhr: XMLHttpRequest, url: string) => {
        xhr.open('GET', this.resolve(url), true)
      },
      loader: unproxiedLoader(Hls),
      startPosition: !item.live && start > 0 ? start / 1000 : -1,
      // Playback.player's load control: a film loads 30 s to 3 minutes ahead; live starts on little and
      // keeps what it loaded during a pause.
      maxBufferLength: item.live ? 8 : 30,
      maxMaxBufferLength: item.live ? 300 : 180,
      backBufferLength: item.live ? 300 : 90,
      // Live plays at its own speed: no catching up by playing faster.
      maxLiveSyncPlaybackRate: 1,
      liveDurationInfinity: true,
      // The first playlist: no retries of hls.js's own (it would not retry a 404 at all); the engine retries
      // it as Media3's loader does (Engine.LoadRetry), buffering meanwhile.
      manifestLoadPolicy: {
        default: {
          maxTimeToFirstByteMs: 12_000,
          maxLoadTimeMs: 20_000,
          timeoutRetry: { maxNumRetry: 0, retryDelayMs: 0, maxRetryDelayMs: 0 },
          errorRetry: { maxNumRetry: 0, retryDelayMs: 0, maxRetryDelayMs: 0 },
        },
      },
      // Retries close together, as Playback.player's `patient` policy.
      fragLoadPolicy: {
        default: {
          maxTimeToFirstByteMs: 12_000,
          maxLoadTimeMs: 20_000,
          timeoutRetry: { maxNumRetry: 4, retryDelayMs: 0, maxRetryDelayMs: 900 },
          errorRetry: { maxNumRetry: 12, retryDelayMs: 300, maxRetryDelayMs: 900 },
        },
      },
    }
    this.setStartHandled()
    const hls = new Hls(config)
    this.hls = hls
    const E = Hls.Events
    hls.on(E.MANIFEST_PARSED, () => {
      // A live stream in several qualities plays the sharpest at once (setForceHighestSupportedBitrate).
      if (item.live && hls.levels.length > 1) hls.currentLevel = hls.levels.length - 1
      this.refreshTracks()
    })
    hls.on(E.LEVEL_SWITCHED, (_e, data) => {
      const l = hls.levels[data.level]
      if (l) this.mergeFormat({ width: l.width, height: l.height, bitrate: l.bitrate, codec: l.videoCodec ?? null, frameRate: Number(l.frameRate) || 0 })
      this.refreshTracks()
    })
    hls.on(E.AUDIO_TRACKS_UPDATED, () => this.refreshTracks())
    hls.on(E.AUDIO_TRACK_SWITCHED, () => this.refreshTracks())
    hls.on(E.FRAG_LOADED, (_e, data) => {
      this.bytes += data.frag.stats.loaded || 0
    })
    hls.on(E.ERROR, (_e, data) => this.hlsError(hls, data))
    hls.attachMedia(this.video)
    hls.loadSource(item.uri)
    if (this.playWhenReady) void (this.video.play() as Promise<void> | undefined)?.catch?.(() => {})
  }

  private hlsError(hls: Hls, data: ErrorData): void {
    if (!data.fatal) return
    if (data.type === 'mediaError' && !this.recoveredMedia && data.details !== 'manifestIncompatibleCodecsError') {
      // hls.js's own advice: one recovery attempt for a decoder hiccup before giving up.
      this.recoveredMedia = true
      hls.recoverMediaError()
      return
    }
    // A piece hls.js gave up on was already retried under the same policy (fragLoadPolicy above).
    const retried = /^frag/.test(String(data.details))
    this.failWith(hlsErrorKind({ type: data.type, details: data.details, response: data.response ? { code: data.response.code ?? 0 } : null, error: data.error }, !!this.mediaItem?.live), !retried)
  }

  private loadTs(mpegts: MpegtsLib, item: MediaItem): void {
    const live = item.live
    const player = mpegts.createPlayer(
      { type: 'mpegts', isLive: live, url: this.resolve(item.uri) },
      {
        enableWorker: false,
        enableStashBuffer: true,
        // A live stream is never cut off to save data: the line allows one stream, reopening it may fail.
        lazyLoad: !live,
        liveSync: false,
        autoCleanupSourceBuffer: true,
        autoCleanupMaxBackwardDuration: 300,
        autoCleanupMinBackwardDuration: 240,
        reuseRedirectedURL: true,
        statisticsInfoReportInterval: 1000,
      } as Mpegts.Config,
    )
    this.ts = player
    const E = mpegts.Events
    player.on(E.MEDIA_INFO, (info: Mpegts.MSEPlayerMediaInfo) => {
      this.tsInfo = info
      // No frame rate: mpegts.js reads one from the H.264 header, Media3's MPEG-TS readers do not, so Android
      // never shows one for these streams.
      this.mergeFormat({ width: info.width, height: info.height, codec: info.videoCodec ?? null, bitrate: info.videoDataRate ? info.videoDataRate * 1000 : 0 })
      this.refreshTracks()
    })
    player.on(E.STATISTICS_INFO, (s: Mpegts.MSEPlayerStatisticsInfo) => {
      this.bytes += (s.speed ?? 0) * 1024
      if (typeof s.decodedFrames === 'number') this.tsFrames = s.decodedFrames
    })
    player.on(E.ERROR, (type: string, detail: string, info?: { code?: number; msg?: string }) => {
      this.failWith(tsErrorKind(type, detail, info))
    })
    player.attachMediaElement(this.video)
    player.load()
    if (this.playWhenReady) void (player.play() as Promise<void> | undefined)?.catch?.(() => {})
  }

  protected unload(): void {
    if (this.hls) {
      this.hls.destroy()
      this.hls = null
    }
    if (this.ts) {
      try {
        this.ts.pause()
        this.ts.unload()
        this.ts.detachMediaElement()
      } catch {
        // Already torn down by an error.
      }
      this.ts.destroy()
      this.ts = null
    }
    super.unload()
  }

  protected loadedBytes(): number | null {
    if (this.hls || this.ts) return Math.round(this.bytes)
    return super.loadedBytes()
  }

  stats() {
    const s = super.stats()
    if (s.decodedFrames === null && this.tsFrames !== null) s.decodedFrames = this.tsFrames
    return s
  }

  protected readTracks(): Tracks {
    const base = super.readTracks()
    const hls = this.hls
    if (hls) {
      const audio: Track[] = hls.audioTracks.map((t, i) =>
        track('audio', 'hls:' + i, {
          language: language(t.lang),
          label: t.name || null,
          codec: t.audioCodec ?? null,
          channels: t.channels ? Number(t.channels.split('/')[0]) || null : null,
          selected: hls.audioTrack === i,
          hearingImpaired: (t.characteristics ?? '').indexOf('describes-music-and-sound') >= 0,
        }),
      )
      const current = hls.currentLevel >= 0 ? hls.currentLevel : hls.loadLevel
      // A playlist without RESOLUTION: the size of the picture that plays.
      const video: Track[] = hls.levels.map((l, i) =>
        track('video', 'lvl:' + i, { width: l.width || (i === current ? this.video.videoWidth : 0) || null, height: l.height || (i === current ? this.video.videoHeight : 0) || null, bitrate: l.bitrate || null, codec: l.videoCodec ?? null, frameRate: Number(l.frameRate) || null, selected: i === current }),
      )
      return { audio: audio.length > 0 ? audio : base.audio, video: video.length > 0 ? video : base.video, text: base.text }
    }
    const info = this.tsInfo
    if (this.ts && info) {
      const audio = info.hasAudio !== false && info.audioCodec ? [track('audio', '0', { codec: info.audioCodec, channels: typeof info.audioChannelCount === 'number' ? info.audioChannelCount : null, selected: true })] : base.audio
      const video = info.hasVideo !== false && info.videoCodec ? [track('video', '0', { codec: info.videoCodec, width: info.width ?? null, height: info.height ?? null, selected: true })] : base.video
      return { audio, video, text: base.text }
    }
    return base
  }

  selectTrack(type: TrackType, id: string | null): void {
    const hls = this.hls
    if (hls && id !== null && id.indexOf('hls:') === 0) {
      hls.audioTrack = Number(id.slice(4))
      this.refreshTracks()
      return
    }
    if (hls && id !== null && id.indexOf('lvl:') === 0) {
      hls.currentLevel = Number(id.slice(4))
      this.refreshTracks()
      return
    }
    super.selectTrack(type, id)
  }
}

/**
 * hls.js finds a playlist's pieces from the address the playlist came from. Through the development
 * proxy (or the desktop app's relay) that is the proxy's own address, so "piece1.ts" would be looked for
 * next to the proxy. This loader reports the provider's address instead (the one inside the proxy address).
 */
function unproxiedLoader(Hls: HlsClass): HlsConfig['loader'] {
  const Base = Hls.DefaultConfig.loader
  class Unproxied extends Base {
    load(context: Parameters<InstanceType<typeof Base>['load']>[0], config: Parameters<InstanceType<typeof Base>['load']>[1], callbacks: Parameters<InstanceType<typeof Base>['load']>[2]): void {
      const onSuccess = callbacks.onSuccess
      super.load(context, config, {
        ...callbacks,
        onSuccess: (response, stats, ctx, details) => {
          response.url = unproxied(response.url, ctx.url)
          onSuccess(response, stats, ctx, details)
        },
      })
    }
  }
  return Unproxied
}

/** How a proxy address starts: the development proxy's, and the desktop app's relay (platform/desktop.ts). */
const PROXIES = ['/__proxy?url=', 'boschtv-relay://fetch/?url=']

/** The provider's address inside a proxy address ("…/__proxy?url=<address>"); [fallback] for any other. */
export function unproxied(url: string, fallback: string): string {
  for (const marker of PROXIES) {
    const at = url.indexOf(marker)
    if (at < 0) continue
    try {
      return decodeURIComponent(url.slice(at + marker.length).split('&')[0]!)
    } catch {
      return fallback
    }
  }
  return url || fallback
}

/** hls.js's fatal errors → the kinds the Kotlin code tells apart. */
export function hlsErrorKind(data: { type: string; details: string; response?: { code: number } | null; error?: Error | null }, live: boolean): PlayerError {
  const code = data.response?.code ?? 0
  const details = String(data.details)
  const message = details + (data.error?.message ? ': ' + data.error.message : '')
  if (data.type === 'networkError') {
    // A live piece that is gone: the position fell out of the window the server keeps.
    if (live && /^frag/.test(details) && (code === 404 || code === 410)) return { kind: 'behindLiveWindow', status: code, message, code: details }
    if (code >= 400) return { kind: 'http', status: code, message, code: details }
    return { kind: 'network', message, code: details }
  }
  if (data.type === 'mediaError') {
    if (/Incompatible|Codec|manifestParsing/i.test(details)) return { kind: 'format', message, code: details }
    return { kind: 'decoder', message, code: details }
  }
  if (/manifestParsingError|levelEmpty/i.test(details)) return { kind: 'format', message, code: details }
  return { kind: 'unknown', message, code: details }
}

/** mpegts.js's errors → the same kinds. */
export function tsErrorKind(type: string, detail: string, info?: { code?: number; msg?: string }): PlayerError {
  const message = detail + (info?.msg ? ': ' + info.msg : '')
  const code = info?.code ?? 0
  if (type === 'NetworkError') {
    if (detail === 'HttpStatusCodeInvalid' && code >= 400) return { kind: 'http', status: code, message, code: detail }
    return { kind: 'network', message, code: detail }
  }
  if (type === 'MediaError') {
    if (detail === 'MediaMSEError') return { kind: 'decoder', message, code: detail }
    return { kind: 'format', message, code: detail }
  }
  return { kind: 'unknown', message, code: detail }
}
