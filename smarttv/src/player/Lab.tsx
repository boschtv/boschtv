/**
 * A development screen for trying streams in the video engines, by hand and from the tests.
 * Open the app with #player-lab behind the address. Type or paste an address, then Open; the arrows and
 * OK drive the buttons. Everything the engine reports is shown as text (with test ids for e2e/player.spec.ts).
 */
import { useEffect, useRef, useState } from 'react'
import { useBackHandler } from '../kit/focus/back'
import { FocusGroup, Focusable, useFocusRequester } from '../kit/focus/react'
import { useConst, useFlow } from '../kit/hooks'
import { platform } from '../platform'
import { TIME_UNSET, can, type Engine, type PictureMode, type Track } from './engine/Engine'
import { SubtitleLayer } from './engine/SubtitleLayer'
import { VideoSurface } from './engine/VideoSurface'
import css from './Lab.module.css'

const MODES: PictureMode[] = ['fit', 'wide', 'standard', 'fill', 'zoom']

export function Lab(): JSX.Element {
  const engine = useConst<Engine>(() => platform.createEngine())
  useEffect(() => () => engine.release(), [engine])
  const field = useRef<HTMLInputElement>(null)
  const seekField = useRef<HTMLInputElement>(null)
  const first = useFocusRequester()
  const [live, setLive] = useState(false)
  const [small, setSmall] = useState(false)
  const [mode, setMode] = useState<PictureMode>('fit')
  const [speed, setSpeed] = useState(1)
  const [frames, setFrames] = useState(0)
  const [muted, setMuted] = useState(false)
  const [log, setLog] = useState('')
  useEffect(() => {
    first.requestFocus()
  }, [first])
  useEffect(() => engine.renderedFirstFrame.collect(() => setFrames((n) => n + 1)), [engine])
  useBackHandler(true, () => setLog('Back'))

  const state = useFlow(engine.playbackState)
  const error = useFlow(engine.error)
  const playing = useFlow(engine.isPlaying)
  const position = useFlow(engine.position)
  const duration = useFlow(engine.durationFlow)
  const buffered = useFlow(engine.buffered)
  const window_ = useFlow(engine.liveWindow)
  const seeking = useFlow(engine.seeking)
  const tracks = useFlow(engine.tracks)
  const format = useFlow(engine.videoFormat)
  const [stats, setStats] = useState(() => engine.stats())
  useEffect(() => {
    const t = setInterval(() => setStats(engine.stats()), 1000)
    return () => clearInterval(t)
  }, [engine])

  const open = () => {
    const uri = field.current?.value.trim() ?? ''
    if (!uri) return setLog('No address')
    engine.setMediaItem({ uri, live })
    engine.prepare()
    engine.playWhenReady = true
    setFrames(0)
    setLog('Opened')
  }
  const next = (list: Track[]) => {
    if (list.length === 0) return null
    const at = list.findIndex((t) => t.selected)
    return list[(at + 1) % list.length]!
  }
  const caps = engine.capabilities
  const item = engine.mediaItem

  const buttons: Array<[string, () => void]> = [
    ['Address', () => field.current?.focus()],
    [live ? 'Live: on' : 'Live: off', () => setLive(!live)],
    ['Open', open],
    [playing ? 'Pause' : 'Play', () => (engine.playWhenReady ? engine.pause() : engine.play())],
    ['-10 s', () => engine.seekTo(Math.max(0, engine.currentPosition - 10_000))],
    ['+30 s', () => engine.seekTo(engine.currentPosition + 30_000)],
    ['Seek to', () => engine.seekTo(Number(seekField.current?.value || 0))],
    ['Sound', () => {
      const t = next(tracks.audio)
      if (t) engine.selectTrack('audio', t.id)
    }],
    ['Subtitles', () => {
      const on = tracks.text.find((t) => t.selected)
      const list = tracks.text
      const i = on ? list.indexOf(on) + 1 : 0
      engine.selectTrack('text', i < list.length ? list[i]!.id : null)
    }],
    ['Speed ' + speed + '×', () => {
      const s = caps.speeds[(caps.speeds.indexOf(speed) + 1) % caps.speeds.length]!
      engine.setPlaybackSpeed(s)
      setSpeed(s)
    }],
    ['Picture: ' + mode, () => {
      const list = MODES.filter((m) => caps.pictureModes.indexOf(m) >= 0)
      setMode(list[(list.indexOf(mode) + 1) % list.length]!)
    }],
    [small ? 'Full screen' : 'Preview', () => setSmall(!small)],
    [muted ? 'Unmute' : 'Mute', () => {
      engine.volume = muted ? 1 : 0
      setMuted(!muted)
    }],
    ['Stop', () => engine.stop()],
  ]

  return (
    <div className={css.screen}>
      <VideoSurface engine={engine} mode={mode} className={small ? css.preview : css.full} testId="lab-video" />
      <div className={small ? css.previewSubs : css.full}>
        <SubtitleLayer engine={engine} height={small ? 1080 * 0.665 : 1080} width={small ? 1920 * 0.66 : 1920} />
      </div>
      <div className={css.panel}>
        <div className={css.title}>Player lab · {engine.name}</div>
        <div className={css.fields}>
          <input ref={field} className={css.input} data-testid="lab-url" placeholder="http://host/movie/user/pass/1.mp4" />
          <input ref={seekField} className={css.seekInput} data-testid="lab-seek" placeholder="ms" />
        </div>
        <FocusGroup className={css.buttons}>
          {buttons.map(([label, click], i) => (
            <Focusable key={i} className={css.button} focus={i === 0 ? { requester: first } : undefined} onClick={click} data-testid={'lab-btn-' + i}>
              {label}
            </Focusable>
          ))}
        </FocusGroup>
        <div className={css.info}>
          <Row name="State" id="lab-state" value={state + (seeking ? ' (seeking)' : '')} />
          <Row name="Playing" id="lab-playing" value={String(playing)} />
          <Row name="Position" id="lab-position" value={String(position)} />
          <Row name="Duration" id="lab-duration" value={duration === TIME_UNSET ? 'unset' : String(duration)} />
          <Row name="Buffered" id="lab-buffered" value={String(buffered)} />
          <Row name="Live window" id="lab-window" value={window_ ? `${window_.startMs}–${window_.endMs}` : 'none'} />
          <Row name="First frames" id="lab-frames" value={String(frames)} />
          <Row name="Picture" id="lab-format" value={format ? `${format.width}×${format.height} ${format.frameRate || '?'} fps ${format.codec ?? ''}${format.fileBitrate ? ` ${Math.round(format.fileBitrate / 1000)} kbps` : ''}` : 'none'} />
          <Row name="Sound" id="lab-audio" value={tracks.audio.map(describe).join(' | ') || 'none'} />
          <Row name="Video" id="lab-videotracks" value={tracks.video.map(describe).join(' | ') || 'none'} />
          <Row name="Subtitles" id="lab-text" value={tracks.text.map(describe).join(' | ') || 'none'} />
          <Row name="Error" id="lab-error" value={error ? `${error.kind}${error.status ? ' ' + error.status : ''}: ${error.message}` : 'none'} />
          <Row name="Stats" id="lab-stats" value={`frames ${stats.decodedFrames ?? '?'}, dropped ${stats.droppedFrames ?? '?'}, bytes ${stats.loadedBytes ?? '?'}, ahead ${stats.totalBufferedMs} ms`} />
          <Row
            name="Can"
            id="lab-caps"
            value={`speeds ${caps.speeds.join('/')}; switch sound ${can(caps.audioSwitch, item)}; embedded subs ${can(caps.embeddedText, item)}; two videos ${caps.twoVideos}; frame rate ${caps.frameRate}`}
          />
          <Row name="Log" id="lab-log" value={log} />
        </div>
      </div>
    </div>
  )
}

function Row(props: { name: string; id: string; value: string }): JSX.Element {
  return (
    <div className={css.row}>
      <span className={css.name}>{props.name}</span>
      <span data-testid={props.id}>{props.value}</span>
    </div>
  )
}

function describe(t: Track): string {
  const parts = [t.language ?? '?']
  if (t.label) parts.push(t.label)
  if (t.codec) parts.push(t.codec)
  if (t.channels) parts.push(t.channels + ' ch')
  if (t.width) parts.push(`${t.width}×${t.height}`)
  if (t.selected) parts.push('selected')
  return parts.join(' ')
}
