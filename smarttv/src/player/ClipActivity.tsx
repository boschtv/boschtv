/**
 * player/ClipActivity.kt: a replay opened from a notification ([Replays]), full screen. Back (or its end)
 * closes it, and you are where you were.
 *
 * On Android it plays the file [Replays] fetched. Here it plays the catch-up address itself, from [ClipIntent.fromMs]
 * to [ClipIntent.toMs]: the window the file would have held. The end of that window ends the clip, as the end
 * of the file does there. There is no file to delete afterwards, and no software decoder to fall back to
 * (the TV's own player decides): a player error closes the clip, as Kotlin's second error does.
 */
import { useState } from 'react'
import { Activity } from '../kit/activity'
import { withEmoji } from '../kit/Emoji'
import { useLaunched } from '../kit/hooks'
import { Key, type KeyEvent } from '../kit/keys'
import { t } from '../ui/Texts'
import { Playback, countAsWatching, keepScreenOnWhilePlaying } from './Playback'
import type { Engine } from './engine/Engine'
import { VideoSurface } from './engine/VideoSurface'
import css from './ClipActivity.module.css'

/** The extras FILE and LABEL. */
export interface ClipIntent {
  /** What to play. On Android a file the clip was saved in; here an address the TV's player can open. */
  file: string
  label?: string
  /** Where the clip starts and ends in that address, ms (what ClipFetch cut out into the file on Android). */
  fromMs?: number
  toMs?: number
}

export class ClipActivity extends Activity<ClipIntent> {
  private player: Engine | null = null
  private from = 0
  private to = 0
  private stops: Array<() => void> = []

  override onCreate(): void {
    countAsWatching(this)
    const file = this.intent.file
    if (!file) return this.finish()
    this.from = this.intent.fromMs ?? 0
    this.to = this.intent.toMs ?? 0
    const label = this.intent.label ?? ''
    const p = this.make()
    this.setContent(() => <ClipScreen player={p} label={label} from={this.from} to={this.to} />)
  }

  /** The TV's own player. */
  private make(): Engine {
    const p = Playback.player(false)
    p.setMediaItem({ ...Playback.item(this.intent.file), ...(this.from > 0 ? { startPositionMs: this.from } : {}) })
    this.stops.push(
      p.playbackState.subscribe((state) => {
        if (state === 'ended') this.finish()
      }),
      p.error.subscribe((e) => {
        if (e !== null) this.finish()
      }),
    )
    keepScreenOnWhilePlaying(this, p)
    p.prepare()
    p.playWhenReady = true
    this.player = p
    // The end of the window ends the clip: the engine plays on, the file Android had would have stopped.
    if (this.to > 0) {
      this.lifecycleScope.launch(async (s) => {
        for (;;) {
          await s.delay(250)
          if (p.currentPosition >= this.to) return this.finish()
        }
      })
    }
    return p
  }

  override dispatchKeyEvent(event: KeyEvent): boolean {
    const p = this.player
    if (p === null) return super.dispatchKeyEvent(event)
    if (event.action !== 'down') {
      switch (event.key) {
        case Key.BACK:
        case Key.DPAD_CENTER:
          return true
        default:
          return super.dispatchKeyEvent(event)
      }
    }
    switch (event.key) {
      case Key.BACK:
      case Key.DPAD_DOWN:
        this.finish()
        break
      case Key.DPAD_CENTER:
      case Key.MEDIA_PLAY_PAUSE:
        p.playWhenReady = !p.playWhenReady
        break
      case Key.DPAD_LEFT:
      case Key.MEDIA_REWIND:
        p.seekTo(Math.max(p.currentPosition - 10_000, this.from))
        break
      case Key.DPAD_RIGHT:
      case Key.MEDIA_FAST_FORWARD: {
        const to = p.currentPosition + 10_000
        const end = this.to > 0 ? this.to : p.duration
        if (end > 0 && to >= end) this.finish()
        else p.seekTo(to)
        break
      }
      case Key.DPAD_UP:
        break
      default:
        return super.dispatchKeyEvent(event)
    }
    return true
  }

  override onStop(): void {
    super.onStop()
    // Left for another screen (Home button): the replay is done.
    if (!this.isFinishing) this.finish()
  }

  override onDestroy(): void {
    super.onDestroy()
    this.stops.forEach((s) => s())
    this.stops = []
    this.player?.release()
    this.player = null
  }
}

function ClipScreen(p: { player: Engine; label: string; from: number; to: number }): JSX.Element {
  const { player, label, from, to } = p
  const [progress, setProgress] = useState(0)
  useLaunched(async (s) => {
    for (;;) {
      const length = to > 0 ? to - from : player.duration
      setProgress(length > 0 ? Math.min(1, Math.max(0, (player.currentPosition - (to > 0 ? from : 0)) / length)) : 0)
      await s.delay(250)
    }
  }, [player])
  return (
    <div className={css.screen}>
      <VideoSurface engine={player} className={css.video} />
      <div className={css.badge}>
        <span className={'text-labelMedium ' + css.replay}>{t('replay_badge')}</span>
        <span className={'text-titleSmall ' + css.label}>{withEmoji(label)}</span>
      </div>
      <span className={'text-labelLarge ' + css.keys}>{t('clip_keys_back')}</span>
      <div className={css.track}>
        <div className={css.bar} style={{ transform: 'scaleX(' + progress + ')' }} />
      </div>
    </div>
  )
}
