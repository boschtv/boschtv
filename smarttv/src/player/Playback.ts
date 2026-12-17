/**
 * player/Playback.kt: the one place every screen starts something playing from, and the player's rules
 * that are not about one screen (which version starts, which subtitles a file turned out to have, speeds).
 *
 * What is different from Android:
 *  - `ctx` is dropped from every call; a starter opens the activity with [startActivity].
 *  - `player(ctx, live, software, sound): ExoPlayer` is `player(live): Engine`, made by the TV's platform.
 *    The ExoPlayer settings without a counterpart in [Engine] are listed in its comment.
 *  - SharedPreferences ("quality", "seen_tracks") are a [KeyValueStorage] (localStorage on a TV), settable
 *    as [Playback.storage] so a test gives a MemoryStorage.
 *  - `emulator`, `SoundRoute` and `RoutedSink` are Android only (the emulator's decoder, the FFmpeg audio
 *    route): left out. See PORTING.md, "What only Android has".
 */
import { App } from '../App'
import { MutableStateFlow, type StateFlow } from '../kit/flow'
import { overridePendingTransition, startActivity, type Activity } from '../kit/activity'
import { firstOrNull } from '../kit/collections'
import type { Catalog, Version } from '../data/Catalog'
import type { TitleEntity } from '../data/db/Entities'
import type { KeyValueStorage } from '../data/Prefs'
import { MemoryStorage } from '../data/Prefs'
import { Watching } from '../data/Watching'
import { platform } from '../platform'
import { Texts } from '../ui/Texts'
import type { Engine, MediaItem } from './engine/Engine'
import { containerOf } from './engine/Engine'
import { LiveActivity } from './LiveActivity'
import { PlayerActivity } from './PlayerActivity'
import { TrailerActivity } from './TrailerActivity'

/** localStorage where it works (the settings use it too, under their own prefix); else memory. */
function defaultStorage(): KeyValueStorage {
  try {
    if (typeof localStorage !== 'undefined') return localStorage
  } catch (_e) {
    // A TV or a private window that blocks it: memory.
  }
  return new MemoryStorage()
}

/** Kotlin's two SharedPreferences files, as key prefixes in one storage. */
const QUALITY = 'boschtv.quality.'
const SEEN = 'boschtv.seen_tracks.'

function keysWith(s: KeyValueStorage, prefix: string): string[] {
  const out: string[] = []
  for (let i = 0; i < s.length; i++) {
    const k = s.key(i)
    if (k !== null && k.indexOf(prefix) === 0) out.push(k)
  }
  return out
}

/** What this TV shows: a 4K version only on a 4K screen, Dolby Vision only where it can be shown as such. */
class ScreenInfo {
  /** Set by a test; otherwise read from what the TV says about itself (AppContainer.device). */
  uhd: boolean | null = null
  dv: boolean | null = null

  is4k(): boolean {
    if (this.uhd === null) this.uhd = App.container ? App.container.device.uhd : false
    return this.uhd
  }

  /**
   * A TV web app learns only "HDR" from the TV, not which kinds: a 4K TV that says HDR is taken to show
   * Dolby Vision. (Android asks the screen and the decoders for Dolby Vision itself.)
   */
  dolbyVision(): boolean {
    if (this.dv === null) this.dv = App.container ? App.container.device.hdr : false
    return this.dv
  }

  shows(quality: string): boolean {
    switch (quality) {
      case '4K':
        return this.is4k()
      case 'Dolby Vision':
        return this.is4k() && this.dolbyVision()
      default:
        return false
    }
  }
}

class QualityStore {
  /** Stored when the regular version was chosen (or a sharper one lacked the subtitles): no sharper one by itself. */
  readonly REGULAR = -1

  private loaded = false
  private readonly _chosen = new MutableStateFlow<ReadonlyMap<string, number>>(new Map())
  get chosen(): StateFlow<ReadonlyMap<string, number>> {
    return this._chosen
  }

  private load(): KeyValueStorage {
    const p = Playback.storage
    if (!this.loaded) {
      this.loaded = true
      const m = new Map<string, number>()
      for (const k of keysWith(p, QUALITY)) {
        const v = Number(p.getItem(k))
        if (!isNaN(v)) m.set(k.slice(QUALITY.length), v)
      }
      this._chosen.value = m
    }
    return p
  }

  /** @internal A test that swaps [Playback.storage] reads it again. */
  reset(): void {
    this.loaded = false
    this._chosen.value = new Map()
  }

  of(key: string): number | null {
    this.load()
    const v = this._chosen.value.get(key)
    return v === undefined ? null : v
  }

  /** [listing]: a version, [REGULAR] for the regular one, null to let the player pick the sharpest again. */
  choose(key: string, listing: number | null): void {
    const p = this.load()
    if (listing === null) p.removeItem(QUALITY + key)
    else p.setItem(QUALITY + key, String(listing))
    const next = new Map(this._chosen.value)
    if (listing === null) next.delete(key)
    else next.set(key, listing)
    this._chosen.value = next
  }
}

/** A player fades in over the page it was started from, instead of just being there. */
function fade(): void {
  overridePendingTransition('fade_in', 'fade_out')
}

const SEEN_KEEP = 3000
/** How many seen_tracks entries [seen.storage] holds. */
const seen: { storage: KeyValueStorage | null; count: number } = { storage: null, count: 0 }

export const Playback = {
  KEY: 'key',
  EPISODE: 'episode',
  STREAM: 'stream',
  CONTAINER: 'container',
  RESTART: 'restart',
  LISTING: 'listing',
  CHANNEL: 'channel',
  REPLAY_START: 'replayStart',
  /** Open on a panel: "guide" or "channels". */
  PANEL: 'panel',
  /** A goal or card to see again on opening: the match ([EVENT], ESPN's id) and the moment ([MOMENT], see MatchAlerts.momentKey). */
  EVENT: 'event',
  MOMENT: 'moment',

  /** Where "quality" and "seen_tracks" are kept. A test sets a MemoryStorage. */
  storage: defaultStorage() as KeyValueStorage,

  /**
   * Seasons whose episodes arrived too slowly: the listing the player fell back on and until when
   * ("title key:season" to series id and a moment on the device's running clock). The next episode
   * starts there straight away; after that moment, or when the app closes, the best copy is tried again.
   */
  lighter: new Map<string, [number, number]>(),

  /**
   * The listing chosen per series (a sharper one, "4K"), remembered on this TV: every episode of the
   * series plays from it, whether started from its page, an episode, Continue watching or the next-episode
   * button, until the regular one is chosen again (on the series page or in the player).
   */
  /** What this TV shows: a 4K version only on a 4K screen, Dolby Vision only where it can be shown as such. */
  Screen: new ScreenInfo(),

  /**
   * The sharpest version of [t] this TV shows that has the same language and subtitles as the regular one
   * (see Catalog.sharper); null: the regular one is the best there is.
   */
  sharpest(catalog: Catalog, t: TitleEntity): Version | null {
    return firstOrNull(catalog.sharper(t), (it) => Playback.Screen.shows(it.label))
  },

  /**
   * The version [t] starts on: the one chosen for it, else the sharpest this TV shows (in the same language,
   * with the same subtitles); null plays the regular one. Choosing the regular one sticks, as does a sharper
   * version that turned out to lack the subtitles.
   */
  startVersion(catalog: Catalog, t: TitleEntity): number | null {
    const all = catalog.allVersions(t)
    const chosen = Playback.Quality.of(t.key)
    if (chosen === Playback.Quality.REGULAR) return null
    if (chosen === null) return Playback.sharpest(catalog, t)?.streamId ?? null
    return all.slice(1).some((it) => it.streamId === chosen) ? chosen : (Playback.sharpest(catalog, t)?.streamId ?? null)
  },

  Quality: new QualityStore(),

  /**
   * The subtitle languages a version's file turned out to have when it played ("nl,en"), so the panel of
   * another version can offer them. Keyed per film file or per series listing; at most [SEEN_KEEP] kept.
   * With [langs]: stores them.
   */
  seenText(key: string, langs?: readonly string[]): Set<string> {
    const p = Playback.storage
    if (langs === undefined) {
      const v = p.getItem(SEEN + key)
      return new Set(v === null ? [] : v.split(',').filter((it) => it.trim() !== ''))
    }
    const value = langs.join(',')
    const had = p.getItem(SEEN + key)
    if (had === value) return new Set(langs)
    p.setItem(SEEN + key, value)
    // Counting the keys reads the whole storage: done once, then kept up to date.
    if (seen.storage !== p) {
      seen.storage = p
      seen.count = keysWith(p, SEEN).length
    } else if (had === null) seen.count++
    if (seen.count > SEEN_KEEP) {
      const all = keysWith(p, SEEN)
      all.slice(0, all.length - SEEN_KEEP).forEach((k) => p.removeItem(k))
      seen.count = Math.min(all.length, SEEN_KEEP)
    }
    return new Set(langs)
  },

  /** Plays a YouTube trailer full screen inside the app (see TrailerActivity). */
  trailer(youtubeId: string, name: string | null = null, image: string | null = null): void {
    startActivity(TrailerActivity, { video: youtubeId, name, image })
    fade()
  },

  /** [listing]: a series played from another of its listings (a sharper one); without, the one chosen in [Quality]. */
  title(
    key: string,
    episodeId: string | null = null,
    streamId: number | null = null,
    container: string | null = null,
    restart: boolean = false,
    listing: number | null = null,
  ): void {
    startActivity(PlayerActivity, {
      key,
      episode: episodeId,
      restart,
      ...(listing !== null ? { listing } : {}),
      ...(streamId !== null ? { stream: streamId, container } : {}),
    })
    fade()
  },

  live(channelId: number | null = null, panel: string | null = null): void {
    startActivity(LiveActivity, { ...(channelId !== null ? { channel: channelId } : {}), ...(panel !== null ? { panel } : {}) })
  },

  /** The live player on [channelId], playing a goal or card of a match again at once (from a notification). */
  liveMoment(channelId: number, event: string, moment: string): void {
    startActivity(LiveActivity, { channel: channelId, event, moment })
  },

  /** A programme that already aired, from the channel's archive ([start]: when it began). */
  liveReplay(channelId: number, start: number): void {
    startActivity(LiveActivity, { channel: channelId, replayStart: start })
  },

  /** The speeds a film or episode can play at. */
  SPEEDS: [1, 1.25, 1.5, 1.75, 2] as readonly number[],

  /** "1.5×", with the comma of the TV's language ("1,5×"). */
  speedLabel(speed: number): string {
    const s = String(Math.round(speed * 100) / 100)
    return (Texts.language === 'en' ? s : s.replace('.', ',')) + '×'
  },

  /**
   * A player for this TV. [live]: a channel (the live player and the Live TV page's preview).
   *
   * ExoPlayer's settings in Playback.kt and where they went:
   *  - setMinPlaybackSpeed / setMaxPlaybackSpeed(1f) of a live item: MediaItem.live (an engine plays a live
   *    stream at its own speed).
   *  - the .m3u8 mime type: containerOf() reads it from the address.
   *  - setSeekBack/ForwardIncrementMs(10 s): the screens seek by their own steps.
   * The TV's own player decides, with no counterpart in Engine:
   *  - user agent, connect (12 s) and read (20 s) timeouts, cross-protocol redirects;
   *  - TS extractor flags (non-IDR keyframes, access units) and constant-bitrate seeking;
   *  - the patient load-error policy (12 retries, at most 900 ms apart);
   *  - the track selector: live sound in the TV's language or Dutch, main role, highest bitrate at once;
   *    films English sound; Dutch subtitles, never undetermined ones (the screens choose tracks themselves);
   *  - buffer sizes (live 8 s to 300 s within 72 MB, 1.5 s to start, 4 s after a stall; films 30 s to 180 s);
   *  - renderers: decoder fallback, the FFmpeg audio extension, software decoding ([software]) and the
   *    sound route ([sound]): Android only;
   *  - audio attributes (media, movie) and audio focus.
   */
  player(live: boolean): Engine {
    void live
    return platform.createEngine()
  },

  /** [title] and [subtitle] are what the TV and a voice assistant show for what is playing. */
  item(url: string, title: string | null = null, subtitle: string | null = null, live: boolean = false): MediaItem {
    // A live stream plays at its own speed. By default the player runs it 3% slower or faster to stay a
    // set distance behind live, which makes the sound waver and the picture judder on a TV. ([live] tells the engine.)
    const item: MediaItem = { uri: url, live }
    if (title !== null && title.trim() !== '') {
      item.title = title
      if (subtitle !== null) item.subtitle = subtitle
    }
    if (containerOf({ uri: url }) === 'hls') item.container = 'hls'
    return item
  },
}

export function clock(ms: number): string {
  const s = Math.max(Math.floor(ms / 1000), 0)
  const two = (n: number) => (n < 10 ? '0' : '') + n
  return s >= 3600 ? `${Math.floor(s / 3600)}:${two(Math.floor((s % 3600) / 60))}:${two(s % 60)}` : `${Math.floor(s / 60)}:${two(s % 60)}`
}

/** Counts this screen as watching from the moment it shows until it is left: see data/Watching. */
export function countAsWatching(activity: Activity<unknown>): void {
  activity.lifecycle.addObserver((event) => {
    if (event === 'ON_START') Watching.started()
    if (event === 'ON_STOP') Watching.stopped()
  })
}

/**
 * Keeps the screen on only while something plays (or is loading to play). Paused, stopped or at the
 * end, the TV's own timer runs again, so its screensaver or ambient mode can start as in any other app.
 */
export function keepScreenOnWhilePlaying(activity: Activity<unknown>, player: Engine): void {
  let on: boolean | null = null
  const apply = () => {
    const state = player.playbackState.value
    const next = player.playWhenReadyFlow.value && (state === 'ready' || state === 'buffering')
    if (next === on) return
    on = next
    platform.keepAwake(next)
  }
  const stops = [player.playWhenReadyFlow.subscribe(apply), player.playbackState.subscribe(apply)]
  // Android clears the window's flag with the window; here the activity's end lets the TV sleep again.
  activity.lifecycle.addObserver((event) => {
    if (event !== 'ON_DESTROY') return
    stops.forEach((s) => s())
    if (on) platform.keepAwake(false)
  })
  apply()
}
