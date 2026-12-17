/**
 * player/TrailerActivity.kt: a trailer, full screen inside the app. Trailers live on YouTube, which hands
 * out no video file our own player could play, so this uses YouTube's official embedded player. The remote
 * works as in the player: OK pauses and plays, left and right skip 10 seconds, Back closes; it also closes
 * when the trailer ends.
 *
 * Until the video really plays, the title's own backdrop and a spinner stand in front of it, so starting
 * a trailer looks like starting a film rather than a black screen with YouTube's loading chrome.
 *
 * On Android a WebView loads a small page with the iframe. Here the page is the app: the same iframe, the
 * same player parameters and the same IFrame Player API sit in this screen. Known limit: YouTube refuses
 * to play in a page that has no web address of its own (an app a TV starts from its files), so on LG and
 * Samsung this can work only when the app is hosted. The refusal arrives as the player's error event (or
 * as silence, which the timeout turns into the same ending): the trailer closes with the note, as
 * Kotlin does when the video cannot play.
 */
import { useEffect, useRef } from 'react'
import { Activity } from '../kit/activity'
import { AnimatedVisibility } from '../kit/anim'
import { MutableStateFlow } from '../kit/flow'
import { useFlow } from '../kit/hooks'
import { Image } from '../kit/Image'
import { Key, type KeyEvent } from '../kit/keys'
import { platform } from '../platform'
import { t } from '../ui/Texts'
import { countAsWatching } from './Playback'
import css from './TrailerActivity.module.css'

/** The extras VIDEO, NAME and IMAGE. */
export interface TrailerIntent {
  /** YouTube's id of the video (11 characters). */
  video: string
  name?: string | null
  image?: string | null
}

/** The part of YouTube's IFrame Player API this screen uses. */
interface YTPlayer {
  playVideo(): void
  pauseVideo(): void
  getPlayerState(): number
  getCurrentTime(): number
  seekTo(seconds: number, allowSeekAhead: boolean): void
  destroy(): void
}
interface YTApi {
  Player: new (
    el: HTMLElement,
    opts: { events: { onReady: (e: { target: YTPlayer }) => void; onStateChange: (e: { data: number }) => void; onError: (e: { data: number }) => void } },
  ) => YTPlayer
}

const TIMEOUT_MS = 25_000
const ID = /^[A-Za-z0-9_-]{11}$/

export class TrailerActivity extends Activity<TrailerIntent> {
  private yt: YTPlayer | null = null
  private readonly playing = new MutableStateFlow(false)
  private readonly host = new MutableStateFlow<HTMLIFrameElement | null>(null)
  private timer: ReturnType<typeof setTimeout> | null = null
  private ended = false

  override onCreate(): void {
    countAsWatching(this)
    const id = this.intent.video
    if (!ID.test(id ?? '')) return this.finish()
    const name = this.intent.name ?? null
    const image = this.intent.image ?? null
    // window.addFlags(FLAG_KEEP_SCREEN_ON): the TV's screensaver stays away until the trailer is closed.
    platform.keepAwake(true)
    this.setContent(() => <TrailerScreen id={id} name={name} image={image} playing={this.playing} onFrame={(el) => this.attach(el)} />)
    this.lifecycleScope.launch(async (s) => {
      await s.delay(TIMEOUT_MS)
      if (!this.playing.value) this.failed()
    })
  }

  /** The iframe is in the page from the start, so YouTube starts loading at once; the script that lets us steer it loads alongside. */
  private attach(el: HTMLIFrameElement | null): void {
    if (el === null || this.host.value === el) return
    this.host.value = el
    loadYouTubeApi().then(
      (YT) => {
        if (this.isDestroyed || this.host.value !== el) return
        this.yt = new YT.Player(el, {
          events: {
            onReady: (e) => e.target.playVideo(),
            onStateChange: (e) => {
              // YouTube shows its own title for a moment when playback starts; the backdrop fades out just after.
              if (e.data === 1 && !this.playing.value) {
                this.timer = setTimeout(() => {
                  this.playing.value = true
                }, 500)
              }
              if (e.data === 0) this.finish()
            },
            onError: () => this.failed(),
          },
        })
      },
      () => {
        // The script itself did not come (no connection): the video cannot play either.
        this.failed()
      },
    )
  }

  override dispatchKeyEvent(event: KeyEvent): boolean {
    if (event.action !== 'down') return super.dispatchKeyEvent(event)
    const w = this.yt
    if (w === null) {
      // Not steerable yet: Back still closes.
      if (event.key === Key.BACK) {
        this.finish()
        return true
      }
      return super.dispatchKeyEvent(event)
    }
    switch (event.key) {
      case Key.DPAD_CENTER:
      case Key.MEDIA_PLAY_PAUSE:
      case Key.MEDIA_PLAY:
      case Key.MEDIA_PAUSE:
        this.toggle(w)
        break
      case Key.DPAD_LEFT:
      case Key.MEDIA_REWIND:
        this.skip(w, -10)
        break
      case Key.DPAD_RIGHT:
      case Key.MEDIA_FAST_FORWARD:
        this.skip(w, 10)
        break
      case Key.BACK:
        this.finish()
        break
      default:
        return super.dispatchKeyEvent(event)
    }
    return true
  }

  private toggle(w: YTPlayer): void {
    if (!w.getPlayerState) return
    if (w.getPlayerState() === 1) w.pauseVideo()
    else w.playVideo()
  }

  private skip(w: YTPlayer, seconds: number): void {
    if (w.seekTo) w.seekTo(Math.max(0, w.getCurrentTime() + seconds), true)
  }

  private failed(): void {
    if (this.isFinishing) return
    toast(t('trailer_failed'))
    this.finish()
  }

  // Leaving the screen stops the sound at once; nothing keeps playing in the background.
  override onPause(): void {
    super.onPause()
    this.yt?.pauseVideo?.()
  }

  override onDestroy(): void {
    if (this.timer !== null) clearTimeout(this.timer)
    this.timer = null
    try {
      this.yt?.destroy()
    } catch (e) {
      // the iframe may be gone already
    }
    this.yt = null
    this.host.value = null
    platform.keepAwake(false)
    super.onDestroy()
  }
}

function TrailerScreen(p: { id: string; name: string | null; image: string | null; playing: MutableStateFlow<boolean>; onFrame: (el: HTMLIFrameElement | null) => void }): JSX.Element {
  const playing = useFlow(p.playing)
  const ref = useRef<HTMLIFrameElement>(null)
  useEffect(() => {
    p.onFrame(ref.current)
    return () => p.onFrame(null)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  const origin = originFor()
  const src =
    'https://www.youtube.com/embed/' +
    p.id +
    '?autoplay=1&controls=0&rel=0&iv_load_policy=3&playsinline=1&fs=0&disablekb=1&enablejsapi=1&origin=' +
    encodeURIComponent(origin)
  return (
    <div className={css.screen}>
      {/* tabIndex -1: the remote's keys go to this screen, not into the page */}
      <iframe ref={ref} className={css.frame} src={src} allow="autoplay; encrypted-media" tabIndex={-1} title="trailer" />
      <AnimatedVisibility visible={!playing} enter={0} exit={400} fill className={css.cover}>
        <div className={css.cover}>
          {p.image !== null && (
            <div className={css.backdrop}>
              <Image src={p.image} scale="crop" />
            </div>
          )}
          <div className={css.gradient} />
          <div className={css.info}>
            <Spinner />
            {p.name !== null && <span className={css.name}>{p.name}</span>}
            <span className={css.trailer}>{t('trailer')}</span>
          </div>
        </div>
      </AnimatedVisibility>
    </div>
  )
}

/**
 * The embedded player wants to know which site it is on. Android says "https://boschtv.github.io" for its
 * address-less page; here the page's own origin is the right one when it has one (http or https), and only
 * an app run from files has to make do with that stand-in (YouTube may then refuse, see above).
 */
function originFor(): string {
  const o = window.location.origin
  return o && o.indexOf('http') === 0 ? o : 'https://boschtv.github.io'
}

/** PlayerActivity.kt's Spinner: a comet going round, a bright head with a tail that fades out behind it. */
function Spinner(): JSX.Element {
  return (
    <svg className={css.spinner} viewBox="0 0 46 46" aria-hidden>
      <defs>
        <linearGradient id="comet" x1="0" y1="1" x2="1" y2="0">
          <stop offset="0" stopColor="#2979FF" stopOpacity="0" />
          <stop offset="0.6" stopColor="#2979FF" />
          <stop offset="1" stopColor="#F2F5FC" />
        </linearGradient>
      </defs>
      <circle cx="23" cy="23" r="21.25" fill="none" stroke="url(#comet)" strokeWidth="3.5" strokeLinecap="round" strokeDasharray="72 200" />
    </svg>
  )
}

let loading: Promise<YTApi> | null = null

/** YouTube's script that lets us steer the player. It calls a global when it is ready. */
function loadYouTubeApi(): Promise<YTApi> {
  const w = window as unknown as { YT?: YTApi & { loaded?: number }; onYouTubeIframeAPIReady?: () => void }
  if (w.YT && w.YT.Player) return Promise.resolve(w.YT)
  if (loading !== null) return loading
  loading = new Promise<YTApi>((resolve, reject) => {
    const before = w.onYouTubeIframeAPIReady
    w.onYouTubeIframeAPIReady = () => {
      before?.()
      resolve(w.YT as YTApi)
    }
    const s = document.createElement('script')
    s.async = true
    s.src = 'https://www.youtube.com/iframe_api'
    s.onerror = () => {
      loading = null
      reject(new Error('YouTube script did not load'))
    }
    document.head.appendChild(s)
  })
  return loading
}

/** Android's Toast (LENGTH_LONG): a note over whatever screen is there when this one has closed. */
function toast(text: string): void {
  const stage = document.getElementById('stage') ?? document.body
  const el = document.createElement('div')
  el.className = css.toast
  el.textContent = text
  stage.appendChild(el)
  setTimeout(() => {
    if (el.parentNode) el.parentNode.removeChild(el)
  }, 3500)
}
