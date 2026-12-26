/**
 * The subtitles inside a film's file, on LG. The TV's player reads them, but `video.textTracks` stays empty for
 * MKV and MP4, so the page never hears of them. The TV's media service does tell, and can switch them on; the TV
 * then draws them itself, in its own letters.
 *
 * LG does not document this service for apps. What is done here is what other apps report working (webOS 4.5
 * to 6.5 and a C5); a TV that refuses or stays silent plays on without these tracks, as before.
 */
import type { TvText, TvTextTrack } from '../player/engine/Html5Engine'
import { callOnce, type LunaBridge, type WebosEnv } from './webos'

const MEDIA = 'luna://com.webos.media/'
/** The TV tells the tracks once, about when the file opens: it has to be asked as soon as the file has an id. */
const POLL_MS = 25
/** After this the TV is not going to say; its messages come several times a second. */
const GIVE_UP_MS = 60_000
/** A track chosen right after switching subtitles on is lost. */
const SETTLE_MS = 500
const ANSWER_MS = 3_000

interface SourceInfo {
  programInfo?: Array<{ subtitleTrackInfo?: Array<Record<string, unknown> | null> }>
}

/** The tracks in one of the service's messages; null when it does not list any (an empty list is an answer). */
export function tvTextTracks(json: string): TvTextTrack[] | null {
  // Most messages only say how much is loaded: not worth reading.
  if (json.indexOf('"sourceInfo"') < 0) return null
  let info: SourceInfo | undefined
  try {
    info = (JSON.parse(json) as { sourceInfo?: SourceInfo }).sourceInfo
  } catch (_ignored) {
    return null
  }
  // Without the list the TV has said nothing about subtitles; only an empty one says there are none.
  const list = info?.programInfo?.[0]?.subtitleTrackInfo
  if (!Array.isArray(list)) return null
  return list.map((t) => {
    const lang = t?.language
    return {
      language: typeof lang === 'string' && lang !== '(null)' ? lang : null,
      bitmap: [t?.type, t?.codec, t?.format].some((it) => typeof it === 'string' && /pgs|vobsub|dvd|dvb|bitmap|image/i.test(it)),
    }
  })
}

export function createTvText(env: WebosEnv, video: HTMLVideoElement): TvText {
  /** The file's id at the TV's player; the one before is still there for a moment after a new file is set. */
  let id: string | null = null
  let last: string | null = null
  let count = 0
  let poll: ReturnType<typeof setInterval> | null = null
  let giveUp: ReturnType<typeof setTimeout> | null = null
  let bridge: LunaBridge | null = null
  /** Bumped by every choice and by [close]: a step of an older one does nothing more. */
  let run = 0
  /** The track the TV holds, and whether subtitles went off since. */
  let held: number | null = null
  let off = false

  const quiet = (): void => {
    if (poll !== null) clearInterval(poll)
    if (giveUp !== null) clearTimeout(giveUp)
    poll = giveUp = null
    if (bridge !== null) {
      bridge.onservicecallback = null
      bridge.cancel()
      bridge = null
    }
  }

  const ask = async (method: string, payload: object): Promise<boolean> =>
    (await callOnce(env, MEDIA + method, { mediaId: id, ...payload }, ANSWER_MS)) !== null

  const choose = async (index: number): Promise<boolean> => {
    if (!(await ask('selectTrack', { type: 'text', index }))) return false
    held = index
    return true
  }

  const pause = (): Promise<void> => new Promise((go) => setTimeout(go, SETTLE_MS))

  const show = async (index: number, mine: number): Promise<boolean> => {
    if (!(await ask('setSubtitleEnable', { enable: true }))) return false
    await pause()
    if (mine !== run) return true
    // The same track again after Off stays invisible on some TVs; by way of another one it comes back.
    if (off && held === index && count > 1) {
      await choose(index === 0 ? 1 : 0)
      await pause()
      if (mine !== run) return true
    }
    if (!(await choose(index))) return false
    off = false
    return true
  }

  return {
    open(onTracks) {
      quiet()
      giveUp = setTimeout(quiet, GIVE_UP_MS)
      poll = setInterval(() => {
        const now = (video as { mediaId?: unknown }).mediaId
        if (typeof now !== 'string' || now === '' || now.charAt(0) === '<') return
        if (now === last && video.readyState < 1) return
        if (poll !== null) clearInterval(poll)
        poll = null
        id = last = now
        const b = env.newBridge()
        if (b === null) return quiet()
        bridge = b
        b.onservicecallback = (json) => {
          const tracks = tvTextTracks(json)
          if (tracks === null) return
          quiet()
          count = tracks.length
          onTracks(tracks)
        }
        b.call(MEDIA + 'subscribe', JSON.stringify({ mediaId: now, subscribe: true }))
      }, POLL_MS)
    },

    select(index, refused) {
      const mine = ++run
      if (index === null) {
        off = true
        void ask('setSubtitleEnable', { enable: false })
        return
      }
      void show(index, mine).then((ok) => {
        if (!ok && mine === run) refused()
      })
    },

    close() {
      run++
      quiet()
      id = null
      held = null
      off = false
      count = 0
    },
  }
}
