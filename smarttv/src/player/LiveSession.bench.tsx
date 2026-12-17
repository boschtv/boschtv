/**
 * #bench/live-session?channel=2001: the app's live session on its own. The picture full screen, the main
 * fields of LiveState as text beside it, and the remote calling the session:
 *   Up / Down     next / previous channel of the zap list (tune, as held up/down: a beat before opening)
 *   OK            pause / resume
 *   Left / Right  30 seconds back / ahead
 *   s (Stop)      back to live
 */
import { useEffect } from 'react'
import type { AppContainer } from '../App'
import { useFocusRequester, Focusable } from '../kit/focus/react'
import { useFlow } from '../kit/hooks'
import { Key } from '../kit/keys'
import type { Benches } from '../workbench'
import { VideoSurface } from './engine/VideoSurface'
import type { PictureMode } from './engine/Engine'
import { PictureSize, type LiveSession } from './LiveSession'

const MODES: Record<string, PictureMode> = { ORIGINAL: 'fit', WIDE: 'wide', STANDARD: 'standard', STRETCH: 'fill', ZOOM: 'zoom' }

function Field(p: { name: string; value: unknown }): JSX.Element {
  const text = p.value === null || p.value === undefined ? '-' : String(p.value)
  return (
    <div style={{ display: 'flex' }}>
      <span style={{ width: 220, color: '#8A90B0' }}>{p.name}</span>
      <span data-testid={'ls-' + p.name}>{text}</span>
    </div>
  )
}

function SessionBench(p: { session: LiveSession; channel: number | null }): JSX.Element {
  const { session } = p
  const s = session.state
  const current = useFlow(s.current)
  const version = useFlow(s.version)
  const buffering = useFlow(s.buffering)
  const problem = useFlow(s.problem)
  const behind = useFlow(s.behind)
  const paused = useFlow(s.paused)
  const lagMs = useFlow(s.lagMs)
  const hint = useFlow(s.hint)
  const opened = useFlow(s.opened)
  const zapList = useFlow(s.zapList)
  const audio = useFlow(s.audio)
  const text = useFlow(s.text)
  const stats = useFlow(s.stats)
  const size = useFlow(s.size)
  const programmes = useFlow(s.programmes)
  const focus = useFocusRequester()

  useEffect(() => {
    const host = {}
    session.attach(host)
    void session.start(p.channel)
    focus.requestFocus()
    return () => session.detach(host)
  }, [session, p.channel, focus])

  const zap = (step: number) => {
    const list = s.zapList.value
    const cur = s.current.value
    if (list.length === 0 || cur === null) return
    const i = list.findIndex((it) => it.family === cur.family)
    session.tune(list[(i + step + list.length) % list.length]!)
  }

  return (
    <div style={{ position: 'absolute', left: 0, top: 0, width: 1920, height: 1080, background: '#000' }}>
      <VideoSurface engine={session.player} mode={MODES[size.name] ?? 'fit'} testId="ls-video" style={{ position: 'absolute', left: 0, top: 0, width: 1920, height: 1080 }} />
      <Focusable
        focus={{
          requester: focus,
          onKey: (e) => {
            if (e.action !== 'down') return false
            switch (e.key) {
              case Key.DPAD_UP:
                zap(1)
                return true
              case Key.DPAD_DOWN:
                zap(-1)
                return true
              case Key.DPAD_CENTER:
                session.togglePause()
                return true
              case Key.DPAD_LEFT:
                session.skip(-30_000)
                return true
              case Key.DPAD_RIGHT:
                session.skip(30_000)
                return true
              case Key.MEDIA_STOP:
                session.goLive()
                return true
              default:
                return false
            }
          },
        }}
        style={{
          position: 'absolute', right: 48, top: 48, width: 760, padding: 32, background: 'rgba(10,10,34,0.82)',
          color: '#E8EAF6', font: '26px/1.5 monospace', borderRadius: 16,
        }}
      >
        <Field name="channel" value={current ? `${current.name} (${current.family})` : null} />
        <Field name="version" value={version ? `${version.label} #${version.copy.id}` : null} />
        <Field name="buffering" value={buffering} />
        <Field name="opened" value={opened} />
        <Field name="problem" value={problem} />
        <Field name="paused" value={paused} />
        <Field name="behind" value={behind} />
        <Field name="lagMs" value={lagMs} />
        <Field name="hint" value={hint} />
        <Field name="now" value={programmes[0]?.title} />
        <Field name="zap" value={zapList.length} />
        <Field name="size" value={size === PictureSize.ORIGINAL ? 'ORIGINAL' : size.name} />
        <Field name="audio" value={audio.map((it) => (it.selected ? '*' : '') + it.label).join(', ')} />
        <Field name="text" value={text.map((it) => (it.selected ? '*' : '') + it.label).join(', ')} />
        <Field name="stats" value={stats ? `${stats.width}x${stats.height} ${stats.videoCodec ?? ''} ${stats.audio ?? ''} buf ${stats.buffered} stalls ${stats.stalls}` : null} />
      </Focusable>
    </div>
  )
}

export const benches: Benches = {
  'live-session': (params, c: AppContainer) => {
    const ch = params.get('channel')
    return <SessionBench session={c.liveSession} channel={ch !== null ? Number(ch) : null} />
  },
}
