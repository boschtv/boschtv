/**
 * A stand-in [Engine] for tests: nothing plays, everything is set by hand. Every call is written down in
 * [calls] ("setMediaItem", "prepare", "play", "seekTo 5000", …), and the flows are the engine's own
 * [EngineFlows], so a test drives what a real player would report:
 *
 *     const e = new FakeEngine()
 *     e.state('ready')                      // onPlaybackStateChanged(STATE_READY)
 *     e.fail({ kind: 'http', status: 404, message: '' })
 *     e.flows.tracks.value = { audio: [track('audio', 'a1', { language: 'nl', selected: true })], video: [], text: [] }
 */
import {
  TIME_UNSET,
  EngineFlows,
  type Capabilities,
  type Engine,
  type EngineStats,
  type MediaItem,
  type PictureMode,
  type PlaybackState,
  type PlayerError,
  type TrackType,
} from './Engine'

/** What a desktop browser's engine can do: everything. A test narrows it to play a TV that cannot. */
export const FULL_CAPABILITIES: Capabilities = {
  speeds: [1, 1.25, 1.5, 1.75, 2],
  audioSwitch: ['hls', 'ts', 'mp4', 'mkv', 'other'],
  embeddedText: ['hls', 'ts', 'mp4', 'mkv', 'other'],
  bitmapSubtitles: false,
  twoVideos: true,
  videoOff: true,
  volume: true,
  pictureModes: ['fit', 'wide', 'standard', 'fill', 'zoom'],
  frameRate: true,
  rectangle: true,
}

export class FakeEngine implements Engine {
  readonly name = 'fake'
  capabilities: Capabilities
  readonly flows = new EngineFlows()
  /** Every call, in order. */
  readonly calls: string[] = []

  mediaItem: MediaItem | null = null
  currentPosition = 0
  duration = TIME_UNSET
  bufferedPosition = 0
  isSeekable = true
  /** What [stats] returns; a test changes it. */
  statsNow: EngineStats = { bufferedPositionMs: 0, totalBufferedMs: 0, decodedFrames: null, droppedFrames: null, loadedBytes: null, bitrate: null }
  host: HTMLElement | null = null
  pictureMode: PictureMode = 'fit'
  speed = 1
  videoEnabled = true
  released = false
  private vol = 1

  constructor(capabilities: Partial<Capabilities> = {}) {
    this.capabilities = { ...FULL_CAPABILITIES, ...capabilities }
  }

  /** onPlaybackStateChanged: sets the state (and isPlaying, as a player would). */
  state(s: PlaybackState): void {
    if (s !== 'error') this.flows.error.value = null
    this.flows.playbackState.value = s
    this.flows.isPlaying.value = s === 'ready' && this.flows.playWhenReady.value
  }

  /** onPlayerError. */
  fail(e: PlayerError): void {
    this.flows.fail(e)
  }

  /** Calls made since the last [clearCalls], those starting with [prefix]. */
  callsOf(prefix: string): string[] {
    return this.calls.filter((c) => c.indexOf(prefix) === 0)
  }

  clearCalls(): void {
    this.calls.length = 0
  }

  setDisplay(host: HTMLElement | null): void {
    this.host = host
    this.calls.push('setDisplay')
  }
  relayout(): void {
    this.calls.push('relayout')
  }
  setPictureSize(mode: PictureMode): void {
    this.pictureMode = mode
    this.calls.push('setPictureSize ' + mode)
  }
  setMediaItem(item: MediaItem): void {
    this.mediaItem = item
    this.currentPosition = item.startPositionMs ?? 0
    this.flows.reset()
    this.calls.push('setMediaItem ' + item.uri)
  }
  prepare(): void {
    this.flows.error.value = null
    this.flows.playbackState.value = 'buffering'
    this.calls.push('prepare')
  }
  play(): void {
    this.playWhenReady = true
    this.calls.push('play')
  }
  pause(): void {
    this.playWhenReady = false
    this.calls.push('pause')
  }
  get playWhenReady(): boolean {
    return this.flows.playWhenReady.value
  }
  set playWhenReady(on: boolean) {
    this.flows.playWhenReady.value = on
    this.flows.isPlaying.value = on && this.flows.playbackState.value === 'ready'
  }
  seekTo(positionMs: number): void {
    this.currentPosition = positionMs
    this.calls.push('seekTo ' + positionMs)
  }
  stop(): void {
    this.flows.playbackState.value = 'idle'
    this.flows.isPlaying.value = false
    this.calls.push('stop')
  }
  release(): void {
    this.released = true
    this.calls.push('release')
  }
  setPlaybackSpeed(speed: number): void {
    this.speed = speed
    this.calls.push('setPlaybackSpeed ' + speed)
  }
  get volume(): number {
    return this.vol
  }
  set volume(v: number) {
    this.vol = v
    this.calls.push('volume ' + v)
  }

  get playbackState() {
    return this.flows.playbackState
  }
  get error() {
    return this.flows.error
  }
  get isPlaying() {
    return this.flows.isPlaying
  }
  get playWhenReadyFlow() {
    return this.flows.playWhenReady
  }
  get position() {
    return this.flows.position
  }
  get durationFlow() {
    return this.flows.duration
  }
  get buffered() {
    return this.flows.buffered
  }
  get liveWindow() {
    return this.flows.liveWindow
  }
  get seeking() {
    return this.flows.seeking
  }
  get tracks() {
    return this.flows.tracks
  }
  get videoFormat() {
    return this.flows.videoFormat
  }
  get cues() {
    return this.flows.cues
  }
  get renderedFirstFrame() {
    return this.flows.renderedFirstFrame
  }

  get loadFailed() {
    return this.flows.loadFailed
  }

  selectTrack(type: TrackType, id: string | null): void {
    this.calls.push(`selectTrack ${type} ${id}`)
    const list = this.flows.tracks.value[type].map((t) => ({ ...t, selected: t.id === id }))
    this.flows.tracks.value = { ...this.flows.tracks.value, [type]: list }
  }
  setVideoEnabled(on: boolean): void {
    this.videoEnabled = on
    this.calls.push('setVideoEnabled ' + on)
  }
  stats(): EngineStats {
    return this.statsNow
  }
}
