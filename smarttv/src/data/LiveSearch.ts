/**
 * Search over live TV: channels by name or number, and what is on them by title, match, competition, kind
 * ("darts", "voetbal") or channel. Everything you can play: on now, still to come, and what aired on a channel
 * with catch-up. Every word typed must be found ("ajax psv" finds "PSV - Ajax") (LiveSearch.kt).
 */
import { GuideGenre } from '../core/GuideGenre'
import { SearchText } from '../core/SearchText'
import { compareBy, distinctBy, mapNotNull, maxByOrNull, sortedBy, sortedWith, take } from '../kit/collections'
import { orNull } from '../kit/scope'
import { toIntOrNull } from '../kit/strings'
import { Texts } from '../ui/Texts'
import type { AppDatabase } from './db/AppDatabase'
import type { Airing } from './db/Entities'
import type { LiveChannel, LiveChannels } from './LiveChannels'
import type { LiveSport } from './sport/LiveSport'

const DAY = 86_400_000

export class Hit {
  constructor(readonly channel: LiveChannel, readonly airing: Airing) {}
}

export class Hits {
  constructor(readonly channels: LiveChannel[], readonly onNow: Hit[], readonly later: Hit[], readonly again: Hit[]) {}

  get isEmpty(): boolean {
    return this.channels.length === 0 && this.onNow.length === 0 && this.later.length === 0 && this.again.length === 0
  }
}

export class LiveSearch {
  static Hit = Hit
  static Hits = Hits

  constructor(
    private readonly db: AppDatabase,
    private readonly live: LiveChannels,
    private readonly sport: LiveSport | null = null,
  ) {}

  async find(text: string, now: number = Date.now()): Promise<Hits> {
    const words = LiveSearch.words(text)
    if (words.length === 0 || words.reduce((n, it) => n + it.length, 0) < 2) return new Hits([], [], [], [])
    const snap = await this.live.snapshot()
    const number = toIntOrNull(text.trim())
    const channels = take(
      sortedWith(
        snap.all.filter((ch) => ch.number === number || LiveSearch.all(words, LiveSearch.fold(ch.name))),
        compareBy<LiveChannel>(
          (it) => it.number !== number,
          (it) => !LiveSearch.fold(it.name).startsWith(words[0] as string),
          (it) => it.number,
        ),
      ),
      30,
    )

    // The longest word asks the database (it narrows most); every word is then checked here, accents folded.
    // In another alphabet it finds more than was asked, hence the higher limit.
    const q = maxByOrNull(words, (it) => it.length) as string
    const glob = SearchText.glob(words)
    const exclude = GuideGenre.ADULT
    const airings = (from: number, to: number, latest: boolean, limit: number): Promise<Airing[]> =>
      glob !== null ? this.db.channels().searchAiringsGlob(glob, from, to, exclude, latest, 4000)
        : this.db.channels().searchAirings(q, from, to, exclude, latest, limit)
    const hits = (list: readonly Airing[]): Hit[] => distinctBy(
      mapNotNull(list, (a) => {
        const ch = snap.byFamily.get(a.family) ?? snap.of(a.channelId)
        if (ch === null || ch === undefined) return null
        const parts = [a.title, a.subtitle, a.categories === null ? null : a.categories.split('|').join(' '), ch.name].filter((it): it is string => it !== null)
        if (!LiveSearch.all(words, LiveSearch.fold(parts.join(' ')))) return null
        return new Hit(ch, a)
      }),
      (it) => it.airing.title.toLowerCase() + '\u0000' + it.airing.start,
    )

    // Today's matches by their clubs: a guide that names only the league ("Keuken Kampioen Divisie") still finds them.
    const today = this.sport === null ? [] : (await orNull(() => (this.sport as LiveSport).today(now))) ?? []
    const matches: Hit[] = []
    for (const m of today) {
      const e = m.event
      if (m.over) continue
      const names = [e.title, e.leagueName, e.home?.name ?? null, e.away?.name ?? null].filter((it): it is string => it !== null)
        .concat(e.home?.aliases ?? []).concat(e.away?.aliases ?? [])
      if (!LiveSearch.all(words, LiveSearch.fold(names.join(' ')))) continue
      for (const v of m.versions) {
        matches.push(new Hit(v.channel, {
          channelId: v.channel.main.id, channelName: v.name, logo: v.channel.logo, family: v.channel.family,
          start: e.start, stop: Math.max(v.stop, e.start + 2 * 3_600_000), title: e.title, description: null,
          subtitle: [e.leagueName, v.guess ? Texts.get('channel_unsure') : null].filter((it): it is string => it !== null).join(' · '),
          categories: null, genres: GuideGenre.SPORT, episode: null, image: null, year: null,
        }))
      }
    }
    const isMatch = new Set(matches)
    const coming = matches.concat(hits(await airings(now, now + 8 * DAY, false, 800)))
    const onNow = take(sortedBy(coming.filter((it) => it.airing.start <= now), (it) => it.channel.number), 30)
    // Each show once, at its next time (its page lists the others): a studio on every two hours fills no list.
    const later = take(distinctBy(coming.filter((it) => it.airing.start > now), (it) => it.airing.title.toLowerCase() + (isMatch.has(it) ? it.channel.family : '')), 40)
    // Aired, and still there: a channel with catch-up, within the days it keeps.
    const again = take(distinctBy(
      hits(await airings(now - 7 * DAY, now, true, 400)).filter((h) => {
        if (h.airing.stop > now || !h.channel.archive) return false
        const days = h.channel.copies.reduce((n, it) => Math.max(n, it.archiveDays), -Infinity)
        return h.airing.start > now - (days > 0 ? days : 2) * DAY
      }),
      (it) => it.airing.title.toLowerCase(),
    ), 30)
    return new Hits(channels, onNow, later, again)
  }

  /** How search reads text: see [SearchText]. */
  static fold(s: string): string {
    return SearchText.fold(s)
  }

  static words(text: string): string[] {
    return SearchText.words(text)
  }

  static all(words: readonly string[], haystack: string): boolean {
    return SearchText.all(words, haystack)
  }
}
