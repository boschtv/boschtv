/**
 * Watch progress, "Continue watching", next/new episodes, My List, thumbs and favourite channels, and what
 * they say about a profile's taste. Every change to what a profile made goes through here.
 *
 * Differences from Kotlin:
 *  - `withContext(Dispatchers.IO)` is gone (see the data rules); the work here is reading in-memory tables.
 *  - [Library.favoriteChannelIds] is a StateFlow that follows the active profile and its favourites (Kotlin
 *    builds a cold Flow for each collector). One is made on the first call and kept.
 *  - [Library.toggleFavorite] takes a channel or its copies (Kotlin has two functions of that name).
 *  - [Library.markWatched] and [Library.markNotWatched] take an episode or a list of them, for the same reason.
 *  - `Card.kindLabel` is the function [kindLabel].
 *  - [Library.taste] goes over its titles in the order a JVM `HashMap` of their keys would (see [javaHashOrder]):
 *    sums of Float are not the same in another order, and equal scores keep the order they come in.
 */
import { SeriesList } from './SeriesList'
import { t } from '../ui/Texts'
import { duration } from '../ui/Format'
import { Genre, Service } from '../core/Taxonomy'
import { f32, maskHas } from '../core/Kt'
import { Clock } from '../kit/clock'
import { MutableStateFlow, type StateFlow } from '../kit/flow'
import { coerceAtLeast, coerceIn, distinctBy, firstOrNull, groupBy, maxByOrNull, minByOrNull, sortedByDescending, sortedWith, distinct } from '../kit/collections'
import { isBlank } from '../kit/strings'
import { Mutex, orNull } from '../kit/scope'
import type { ChannelDao } from './db/Daos'
import { KIND_MOVIE, type ChannelEntity, type EpisodeEntity, type TitleEntity } from './db/Entities'
import {
  ContentIds, isEpisode, SUGGESTED, type FavoriteEntity, type ProgressEntity, type RemovedKind, type UserDatabase,
  LIVE, type WatchedEntity,
} from './db/UserDatabase'
import { Card, backdrop, type Catalog } from './Catalog'
import type { Profiles } from './Profiles'
import { WatchedSeasons } from './WatchedSeasons'
import { DAYPARTS, daypart, engagement, genreAffinity } from './Ranking'

/** A title the profile liked, to suggest more like it: how much, and whether with a thumbs up. */
export class Seed {
  constructor(
    readonly card: Card,
    readonly weight: number,
    readonly liked: boolean,
  ) {}
}

/**
 * What we have learned about one profile's taste from what was watched, liked, saved and left alone.
 * [genre] and [service] run from -1 (avoids) to 1 (favourite); see [genreAffinity] for how genres are
 * measured against the catalog.
 */
export class Taste {
  constructor(
    readonly genre: number[],
    readonly service: number[],
    /** Everything started or finished: left out of the recommendation rows. */
    readonly watched: ReadonlySet<string>,
    readonly disliked: ReadonlySet<string>,
    /** What was liked most and most recently, best first: the titles "Because you watched" starts from. */
    readonly seeds: readonly Seed[] = [],
    /** Started and left alone, or thumbs down: what they point to counts against a title. */
    readonly dropped: ReadonlyArray<readonly [string, number]> = [],
    /** Films against series: 1 only films, -1 only series, 0 both alike or too little to tell. */
    readonly kind: number = 0,
    /** The release year liked titles centre on, and how far they spread around it; null with too little to tell. */
    readonly era: readonly [number, number] | null = null,
    /** [genre] for what is watched in one part of the week ([daypart]); null where there is too little of it. */
    readonly parts: ReadonlyArray<number[] | null> = new Array<number[] | null>(DAYPARTS).fill(null),
    /** Seen to the end a good while ago and liked: worth offering again. */
    readonly again: readonly string[] = [],
    /** Watched in the last month and not left after a look, the latest first: what someone is busy with now. */
    readonly lately: ReadonlySet<string> = new Set(),
  ) {}

  get hasHistory(): boolean {
    return this.watched.size > 0 || this.seeds.length > 0
  }

  /** [part]: the part of the week it is now; taste then leans a little towards what is watched at such times. */
  genreScore(mask: number, part: number = -1): number {
    const now = part >= 0 && part < this.parts.length ? this.parts[part] : null
    let s = 0
    let n = 0
    for (const g of Genre.entries) {
      if (!maskHas(mask, g.bit)) continue
      const v = now !== null ? f32(f32(f32(0.7) * (this.genre[g.ordinal] as number)) + f32(f32(0.3) * (now[g.ordinal] as number))) : (this.genre[g.ordinal] as number)
      s = f32(s + v)
      n++
    }
    return n === 0 ? 0 : f32(s / f32(Math.sqrt(n)))
  }

  serviceScore(mask: number): number {
    let s = 0
    for (const v of Service.entries) if (maskHas(mask, v.bit)) s = Math.max(s, this.service[v.ordinal] as number)
    return s
  }

  /** Between -1 and 1: how well a title's release year fits the years this profile watches. */
  eraScore(year: number | null): number {
    if (this.era === null || year === null) return 0
    const [mean, sd] = this.era
    const z = f32(f32(year - mean) / sd)
    return coerceIn(f32(f32(f32(Math.exp(-0.5 * z * z)) * 2) - 1), -1, 1)
  }
}

/** Kind of title as shown ("Film", "Series"): `Card.kindLabel`. */
export function kindLabel(card: Card): string {
  return t(SeriesList.idOf(card.key) !== null ? 'kind_film_series' : card.kind === KIND_MOVIE ? 'kind_movie' : 'kind_series')
}

const MINUTE_MS = 60_000
/** One line of the stats is never longer than this, and never has a longer break in it. */
const EVENING_MS = 12 * 60 * MINUTE_MS
const BREAK_MS = 2 * 60 * MINUTE_MS

export class Library {
  readonly version = new MutableStateFlow(0)
  /** Progress is read and then written: one at a time, or a late save would undo the checkmark of the one before it. */
  private readonly writing = new Mutex()
  private favIds: MutableStateFlow<ReadonlySet<number>> | null = null

  constructor(
    private readonly user: UserDatabase,
    private readonly channels: ChannelDao,
    private readonly catalog: Catalog,
    private readonly profiles: Profiles,
  ) {}

  private get dao() {
    return this.user.library()
  }

  /** Everything read or written here is the active profile's. */
  private pid(): Promise<number> {
    return this.profiles.id()
  }

  /** Screens that show the library rebuild; also called when another profile starts watching. */
  changed(): void {
    this.version.value++
  }

  /** [contentId] comes from [ContentIds]. */
  async progress(contentId: string): Promise<ProgressEntity | null> {
    return this.dao.progress(await this.pid(), contentId)
  }

  /** What was done with the episodes of a series (or with a film); nothing when none of it was watched. */
  async progressOf(titleKey: string): Promise<ProgressEntity[]> {
    const rows = await this.dao.progressOf(await this.pid(), titleKey)
    return rows.some(begun) ? rows.filter((p) => p.updatedAt > 0) : []
  }

  async saveMovie(t: TitleEntity, streamId: number, container: string | null, positionMs: number, durationMs: number): Promise<void> {
    await this.save({
      profileId: await this.pid(), contentId: ContentIds.movie(t.key), titleKey: t.key, season: null, number: null, label: null,
      image: backdrop(t), streamId, container, positionMs, durationMs, finished: false, updatedAt: 0, changedAt: 0, markedAt: 0,
    }, null, t.durationSecs * 1000)
  }

  async saveEpisode(e: EpisodeEntity, positionMs: number, durationMs: number): Promise<void> {
    await this.save(this.episodeRow(await this.pid(), e, positionMs, durationMs), e, e.durationSecs * 1000)
  }

  private episodeRow(profile: number, e: EpisodeEntity, positionMs: number, durationMs: number): ProgressEntity {
    return {
      profileId: profile, contentId: ContentIds.of(e), titleKey: e.titleKey, season: e.season, number: e.number,
      label: t('episode_line', e.season, e.number, e.name), image: e.image, streamId: null, container: null,
      positionMs, durationMs, finished: false, updatedAt: 0, changedAt: 0, markedAt: 0,
    }
  }

  /**
   * The player may not know the length yet (still loading, just retried or switched copy, or a file that
   * does not say): then the length saved before, or the catalog's, is kept. Saving 0 would empty the
   * "Continue watching" bar and its time left.
   */
  private save(p: ProgressEntity, episode: EpisodeEntity | null = null, knownMs: number = 0): Promise<void> {
    return this.writing.withLock(() => this.saveNow(p, episode, knownMs))
  }

  private async saveNow(p: ProgressEntity, episode: EpisodeEntity | null, knownMs: number): Promise<void> {
    const before = await this.dao.progress(p.profileId, p.contentId)
    const dur = p.durationMs > 0 ? p.durationMs : before !== null && before.durationMs > 0 ? before.durationMs : coerceAtLeast(knownMs, 0)
    // Under a minute in: not worth a "Continue watching" tile yet.
    if (p.positionMs < 60_000 && before === null) return
    const end = atEnd(p.positionMs, dur)
    // Watching something again that was already seen keeps its checkmark, and from here on also the place in it.
    // Only a look into it changes nothing.
    const seen = before?.finished === true
    const rewatch = before !== null && rewatching(before)
    if (seen && !rewatch && !end && glimpsed(p.positionMs, dur)) return
    const now = Clock.after(before?.changedAt)
    await this.dao.saveProgress({ ...p, durationMs: dur, finished: seen || end, updatedAt: now, changedAt: now, markedAt: end ? now : before?.markedAt ?? 0 })
    if (end && episode !== null) await this.queueNext(p.profileId, episode, rewatch)
    this.changed()
    if (end && !(before !== null && atEnd(before.positionMs, before.durationMs))) await this.note(p.profileId, p.titleKey, 0, 1)
  }

  /** [ms] of a title was played, for the stats. Where somebody is in it is saved apart (saveMovie, saveEpisode), which also passes this on. */
  played(titleKey: string, ms: number): Promise<void> {
    return this.writing.withLock(async () => this.note(await this.pid(), titleKey, ms, 0))
  }

  /** The same for a live channel. */
  playedLive(channel: string, ms: number): Promise<void> {
    return this.played(LIVE + channel, ms)
  }

  /** Goes on with what was just being watched here, or else begins a new line: see [WatchedEntity]. */
  private async note(profile: number, key: string, ms: number, done: number): Promise<void> {
    const dao = this.user.watched()
    const now = Clock.now()
    const going = await dao.going(profile, key, Math.floor((now - EVENING_MS) / MINUTE_MS))
    if (going !== null && now - ms - going.start * MINUTE_MS - going.ms < BREAK_MS) return dao.save({ ...going, ms: going.ms + ms, done: going.done + done })
    // Zapped past.
    if (ms < MINUTE_MS && done === 0) return
    // Not before the history was last cleared: that would be cleared as well. And what another device began in the same minute stays its own.
    const cleared = (await this.dao.removed(profile)).find((r) => r.kind === 'history')?.at ?? 0
    let start = Math.max(Math.floor((now - ms) / MINUTE_MS), Math.floor(cleared / MINUTE_MS) + 1)
    while ((await dao.at(profile, key, start)) !== null) start++
    await dao.save({ profileId: profile, titleKey: key, start, ms, done, here: true })
  }

  /** What the active profile watched from [from] on, oldest first. */
  async watchedSince(from: number): Promise<WatchedEntity[]> {
    return this.user.watched().since(await this.pid(), Math.floor(from / MINUTE_MS))
  }

  /**
   * Finishing an episode puts the next one in "Continue watching": from the start, or where it was left
   * when it was already begun. One seen before stays seen, and comes up only for who is watching it all
   * again ([rewatch]).
   */
  private async queueNext(profile: number, finished: EpisodeEntity, rewatch = false): Promise<void> {
    const next = await this.nextEpisode(finished.titleKey, finished.id)
    if (next === null) return
    const before = await this.dao.progress(profile, ContentIds.of(next))
    if (before?.finished === true && !rewatch) return
    const row = before !== null && before.finished && !rewatching(before) ? { ...before, positionMs: 0 } : before
    const now = Clock.after(row?.changedAt)
    await this.dao.saveProgress({
      ...(row ?? this.episodeRow(profile, next, 0, next.durationSecs * 1000)),
      updatedAt: now, changedAt: row === null || row.changedAt === SUGGESTED ? SUGGESTED : now,
    })
  }

  /**
   * Ticks an episode off without playing it. The furthest one moves the series on to the episode after it;
   * an earlier one only gets its checkmark, and where the viewer is stays as it was.
   * The same for several episodes of one series at once: a season, or all of it.
   */
  markWatched(e: EpisodeEntity | readonly EpisodeEntity[]): Promise<void> {
    const eps = listOf(e)
    return this.writing.withLock(async () => {
      const key = eps[0]?.titleKey
      if (key === undefined) return
      const profile = await this.pid()
      const rows = await this.dao.progressOf(profile, key)
      const had = new Map(rows.map((p) => [p.contentId, p]))
      const todo = eps.filter((it) => had.get(ContentIds.of(it))?.finished !== true)
      const last = maxByOrNull(todo, (it) => episodeAt(it.season, it.number))
      if (last === null) return
      const now = Clock.after(todo.reduce((at, it) => Math.max(at, had.get(ContentIds.of(it))?.changedAt ?? 0), 0))
      const later = rows.filter((p) => rowAt(p) > episodeAt(last.season, last.number) && begun(p))
      const laterAt = later.reduce((at, p) => Math.min(at, p.updatedAt), Infinity)
      await this.dao.saveAllProgress(todo.map((it) => {
        const before = had.get(ContentIds.of(it)) ?? null
        const dur = before !== null && before.durationMs > 0 ? before.durationMs : it.durationSecs * 1000
        return {
          ...(before ?? this.episodeRow(profile, it, 0, 0)),
          positionMs: dur, durationMs: dur, finished: true,
          updatedAt: later.length > 0 ? Math.min(before?.updatedAt ?? now, laterAt) : now,
          changedAt: now, markedAt: now,
        }
      }))
      if (later.length === 0) await this.queueNext(profile, last)
      this.changed()
    })
  }

  /** Takes the checkmark off: the episode (or several of one series) is to be watched again, from its start. */
  markNotWatched(e: EpisodeEntity | readonly EpisodeEntity[]): Promise<void> {
    const eps = listOf(e)
    return this.writing.withLock(async () => {
      const key = eps[0]?.titleKey
      if (key === undefined) return
      const ids = new Set(eps.map((it) => ContentIds.of(it)))
      const marked = (await this.dao.progressOf(await this.pid(), key)).filter((p) => p.finished && ids.has(p.contentId))
      if (marked.length === 0) return
      const now = Clock.after(marked.reduce((at, p) => Math.max(at, p.changedAt), 0))
      await this.dao.saveAllProgress(marked.map((p) => ({ ...p, positionMs: 0, finished: false, changedAt: now, markedAt: now })))
      this.changed()
    })
  }

  /**
   * Takes back what [markWatched] did to [eps]: they are again as in [before], all rows of their series from
   * before that, and so is the episode that comes next.
   */
  putBack(eps: readonly EpisodeEntity[], before: readonly ProgressEntity[]): Promise<void> {
    return this.writing.withLock(async () => {
      const key = eps[0]?.titleKey
      if (key === undefined) return
      const profile = await this.pid()
      const rows = putBackRows(await this.dao.progressOf(profile, key), before, new Set(eps.map((it) => ContentIds.of(it))))
      if (rows.length === 0) return
      await this.dao.saveAllProgress(rows)
      // Still further than at first, by what else was ticked off: the episode after that is next again.
      const after = await this.dao.progressOf(profile, key)
      const far = furthestSeen(after)
      if (far !== null && !before.some((p) => p.contentId === far.contentId && p.finished) && !after.some((p) => rowAt(p) > rowAt(far) && begun(p))) {
        const e = firstOrNull(await this.catalog.episodes(key), (it) => ContentIds.of(it) === far.contentId)
        if (e !== null) await this.queueNext(profile, e)
      }
      this.changed()
    })
  }

  /** The seasons of series [key], to tick off; null when its episodes could not be loaded. */
  async watchedSeasons(key: string): Promise<WatchedSeasons | null> {
    let eps = await this.catalog.episodes(key)
    if (eps.length === 0) {
      await this.catalog.detail(key, 0)
      eps = await this.catalog.episodes(key)
    }
    return eps.length === 0 ? null : new WatchedSeasons(this, eps, await this.dao.progressOf(await this.pid(), key))
  }

  /**
   * How many episodes of [ep]'s season still come after it; 0 when it is the last (or the season is
   * too short for a countdown to mean anything).
   */
  async leftInSeason(ep: EpisodeEntity): Promise<number> {
    const inSeason = (await this.catalog.episodes(ep.titleKey)).filter((e) => e.season === ep.season)
    return inSeason.length < 3 ? 0 : inSeason.filter((e) => e.number > ep.number).length
  }

  async nextEpisode(titleKey: string, afterId: string): Promise<EpisodeEntity | null> {
    const eps = await this.catalog.episodes(titleKey)
    return eps[eps.findIndex((e) => e.id === afterId) + 1] ?? null
  }

  /**
   * After a catalog refresh: every series we are fully caught up on gets its episode list re-checked,
   * so a newly released episode shows up in "Continue watching" by itself, also when an older episode was
   * opened again since. Done for every profile. A series watched longer ago is only asked for when the provider
   * says something came in since: a show somebody finished years ago still tells about its new season.
   */
  async refreshNextUp(): Promise<void> {
    await this.catalog.refreshWhatsNew()
    let added = false
    for (const profile of await this.profiles.ids()) added = (await this.refreshNextUpOf(profile)) || added
    if (added) this.changed()
  }

  /**
   * Another device saved progress in these series: what comes next is put ready as if it was watched here, and
   * the episodes get the names they have in this catalog.
   */
  async watchedElsewhere(series: ReadonlyArray<readonly [number, string]>): Promise<void> {
    let added = false
    for (const [profile, key] of series) {
      if ((await this.catalog.detail(key, 3600_000)) === null) continue
      const eps = await this.catalog.episodes(key)
      await this.writing.withLock(async () => {
        for (const p of await this.dao.progressOf(profile, key)) {
          if (p.label !== null || !isEpisode(p)) continue
          const e = firstOrNull(eps, (it) => it.season === p.season && it.number === p.number)
          if (e === null) continue
          // In place: it stays where it was, and nobody has to hear about it.
          this.user.progressTable.set({ ...p, label: t('episode_line', e.season, e.number, e.name), image: p.image ?? e.image })
          added = true
        }
      })
      added = (await this.refreshNextUpOf(profile, [key])) || added
    }
    if (added) this.changed()
  }

  /** [only]: just these series, as a next episode and not as a new one. */
  private async refreshNextUpOf(profile: number, only: readonly string[] | null = null): Promise<boolean> {
    const keys = only ?? (await this.dao.begun(profile)).map((b) => b.titleKey).filter((k) => k.startsWith('s:')).slice(0, FOLLOWED)
    let added = false
    let asked = 0
    for (let i = 0; i < keys.length; i++) {
      const key = keys[i] as string
      const rows = await this.dao.progressOf(profile, key)
      const last = furthestSeen(rows)
      if (last === null) continue
      const lastAt = rowAt(last)
      if (rows.some((p) => !p.finished && rowAt(p) > lastAt)) continue
      const title = await this.catalog.title(key)
      if (title === null) continue
      if (only !== null || i < ALWAYS_ASKED || (asked < ALWAYS_ASKED && mayHaveMore(title.addedTs, title.detailAt, Date.now()))) {
        if (i >= ALWAYS_ASKED) asked++
        await this.catalog.detail(key, 3600_000)
      }
      const eps = await this.catalog.episodes(key)
      const next = firstOrNull(eps, (e) => episodeAt(e.season, e.number) > lastAt)
      if (next === null) continue
      await this.writing.withLock(async () => {
        if ((await this.dao.progress(profile, ContentIds.of(next))) !== null) return
        await this.dao.saveProgress({
          ...this.episodeRow(profile, next, 0, next.durationSecs * 1000),
          label: only !== null ? t('episode_line', next.season, next.number, next.name) : next.season > (last.season ?? 0) ? t('new_season_n', next.season) : t('new_episode', next.season, next.number),
          updatedAt: only !== null ? last.updatedAt : Clock.now(), changedAt: SUGGESTED,
        })
        added = true
      })
    }
    return added
  }

  /** The series the episode calendar follows for [profile]: watched in the last half year, or on My List; not one with a thumbs down. */
  async calendarSeries(profile: number | null = null): Promise<string[]> {
    const of = profile ?? (await this.pid())
    const since = Date.now() - 183 * 86_400_000
    const watched = (await this.dao.begun(of)).filter((b) => b.titleKey.startsWith('s:') && b.lastAt > since).map((b) => b.titleKey)
    const keys = distinct([...watched, ...(await this.dao.myList(of)).filter((k) => k.startsWith('s:'))]).slice(0, 60)
    const out: string[] = []
    for (const k of keys) if ((await this.dao.rating(of, k))?.liked !== false) out.push(k)
    return out
  }

  /** How far the active profile is in series [key]: an episode at or before this place ([episodeAt]) was seen; 0 = none. */
  async seenUpTo(key: string): Promise<number> {
    const far = furthestSeen(await this.dao.progressOf(await this.pid(), key))
    return far === null ? 0 : rowAt(far)
  }

  /** One tile per title: the film, or the episode of a series, the viewer is in the middle of ([inProgress]). */
  async continueWatching(): Promise<Card[]> {
    const rows = await this.current(30)
    const cards = await this.catalog.byKeys(rows.map((p) => p.titleKey))
    // An episode shows its own still, as in the episode list: the one stored now, which TMDB may have
    // filled in after the tile was made (the "next episode" tile is made before its still is known).
    const stills = new Map<string, Map<string, string | null>>()
    for (const k of distinctBy(rows.filter((p) => isEpisode(p)).map((p) => p.titleKey), (x) => x)) {
      const m = new Map<string, string | null>()
      for (const e of await this.catalog.episodes(k)) m.set(`${e.season}:${e.number}`, e.image)
      stills.set(k, m)
    }
    const out: Card[] = []
    for (const p of rows) {
      const c = cards.get(p.titleKey)
      if (c === undefined) continue
      const s = isEpisode(p) ? stills.get(p.titleKey)?.get(`${p.season}:${p.number}`) ?? null : null
      const still = s !== null && !isBlank(s) ? s : null
      out.push(c.copy({
        progress: p.durationMs > 0 ? coerceIn(f32(f32(p.positionMs) / f32(p.durationMs)), 0, 1) : 0,
        label: p.label ?? this.remaining(p), wideImage: wideOf(p, c, still),
      }))
    }
    return out
  }

  private remaining(p: ProgressEntity): string | null {
    const left = Math.trunc((p.durationMs - p.positionMs) / 60_000)
    return p.durationMs > 0 && left > 0 ? t('min_left_short', duration(left * 60)) : null
  }

  async rawContinue(limit: number): Promise<ProgressEntity[]> {
    return this.current(limit)
  }

  private async current(limit: number): Promise<ProgressEntity[]> {
    const profile = await this.pid()
    const rows: ProgressEntity[] = []
    groupBy(await this.dao.recentProgress(profile, 200), (p) => p.titleKey).forEach((of) => {
      const at = inProgress(of)
      if (at !== null) rows.push(at)
    })
    return sortedByDescending(await this.shown(rows), (p) => p.updatedAt).slice(0, limit)
  }

  /**
   * Where "Play" on a series should start: the episode in progress, else the one after the furthest seen.
   * All seen: the one after the last watched, for who is watching it all again.
   */
  async resumePoint(titleKey: string): Promise<[EpisodeEntity, number] | null> {
    const eps = await this.catalog.episodes(titleKey)
    if (eps.length === 0) return null
    const rows = await this.dao.progressOf(await this.pid(), titleKey)
    // The history knows an episode by season and number; which video that is comes from the current catalog.
    const current = inProgress(rows)
    const far = furthestSeen(rows)
    const goesOn = far !== null && eps.some((e) => episodeAt(e.season, e.number) > rowAt(far))
    const lastDone = goesOn ? far : lastSeen(rows)
    const [e, isCurrent] = resumeEpisode(eps, current?.season ?? null, current?.number ?? null, lastDone?.season ?? null, lastDone?.number ?? null)
    return [e, isCurrent ? (current as ProgressEntity).positionMs : 0]
  }

  /** The last episode of a series that is seen to its end ([seenAll]), where its page opens; null while there is something to go on with. */
  async seenAllOf(titleKey: string): Promise<EpisodeEntity | null> {
    return seenAll(await this.catalog.episodes(titleKey), await this.dao.progressOf(await this.pid(), titleKey))
  }

  /**
   * Out of "Continue watching" only: what was watched stays watched, and the place in the episode or film
   * is kept for when it is played again from its page.
   */
  async removeFromContinue(titleKey: string): Promise<void> {
    await this.dao.hide({ profileId: await this.pid(), titleKey, at: Clock.now() })
    this.changed()
  }

  /** The titles taken out of "Continue watching" and not watched since. */
  async takenOutOfContinue(): Promise<Set<string>> {
    const profile = await this.pid()
    const hidden = new Map<string, number>()
    for (const h of await this.dao.hidden(profile)) hidden.set(h.titleKey, h.at)
    const out = new Set(hidden.keys())
    for (const key of Array.from(hidden.keys())) for (const p of shownInContinue(await this.dao.progressOf(profile, key), hidden)) out.delete(p.titleKey)
    return out
  }

  /** Leaves out the titles taken out of "Continue watching", unless watched (or given a new episode) since. */
  private async shown(rows: ProgressEntity[]): Promise<ProgressEntity[]> {
    const hidden = new Map<string, number>()
    for (const h of await this.dao.hidden(await this.pid())) hidden.set(h.titleKey, h.at)
    return freshInContinue(shownInContinue(rows, hidden), Clock.now())
  }

  clearHistory(): Promise<void> {
    return this.writing.withLock(async () => {
      const profile = await this.pid()
      await this.noteRemoved(profile, 'history')
      await this.dao.clearAllProgress(profile)
      await this.dao.clearHidden(profile)
      await this.user.watched().clear(profile)
      this.changed()
    })
  }

  async inList(key: string): Promise<boolean> {
    return this.dao.inList(await this.pid(), key)
  }

  /** Remembers that something was taken away (see RemovedEntity), which was put there at [before]. */
  private noteRemoved(profile: number, kind: RemovedKind, what = '', before = 0): Promise<void> {
    return this.dao.noteRemoved({ profileId: profile, kind, what, at: Clock.after(before) })
  }

  /** When [what] was last taken away; 0 when it was not. */
  private removedAt(profile: number, kind: RemovedKind, what: string): number {
    return this.user.removedTable.get([profile, kind, what].join('\u0000'))?.at ?? 0
  }

  private async star(profile: number, ch: ChannelEntity): Promise<void> {
    await this.dao.addFavorite({ profileId: profile, channel: ch.search, epgId: ch.epgId !== null && !isBlank(ch.epgId) ? ch.epgId : null, addedAt: Clock.after(this.removedAt(profile, 'favorite', ch.search)) })
    await this.dao.forgetRemoved(profile, 'favorite', ch.search)
  }

  private async unstar(profile: number, f: FavoriteEntity): Promise<void> {
    await this.noteRemoved(profile, 'favorite', f.channel, f.addedAt)
    await this.dao.removeFavorite(profile, f.channel)
  }

  async toggleList(key: string): Promise<boolean> {
    const profile = await this.pid()
    const now = !(await this.dao.inList(profile, key))
    if (now) {
      await this.dao.addToList({ profileId: profile, titleKey: key, addedAt: Clock.after(this.removedAt(profile, 'list', key)) })
      await this.dao.forgetRemoved(profile, 'list', key)
    } else {
      await this.noteRemoved(profile, 'list', key, this.user.myListTable.get(profile + '\u0000' + key)?.addedAt)
      await this.dao.removeFromList(profile, key)
    }
    this.changed()
    return now
  }

  async myList(): Promise<Card[]> {
    const keys = await this.dao.myList(await this.pid())
    const cards = await this.catalog.byKeys(keys)
    const out: Card[] = []
    for (const k of keys) {
      const c = cards.get(k)
      if (c !== undefined) out.push(c)
    }
    return out
  }

  async rating(key: string): Promise<boolean | null> {
    const r = await this.dao.rating(await this.pid(), key)
    return r === null ? null : r.liked
  }

  async rate(key: string, liked: boolean | null): Promise<void> {
    const profile = await this.pid()
    if (liked === null) {
      await this.noteRemoved(profile, 'rating', key, (await this.dao.rating(profile, key))?.at)
      await this.dao.unrate(profile, key)
    } else {
      await this.dao.rate({ profileId: profile, titleKey: key, liked, at: Clock.after((await this.dao.rating(profile, key))?.at ?? this.removedAt(profile, 'rating', key)) })
      await this.dao.forgetRemoved(profile, 'rating', key)
    }
    this.changed()
  }

  /* ---------- favourite channels ---------- */

  private async found(favorites: readonly FavoriteEntity[]): Promise<Map<FavoriteEntity, ChannelEntity[]>> {
    const epg: string[] = []
    for (const f of favorites) if (f.epgId !== null) epg.push(f.epgId)
    return matchFavorites(favorites, await this.channels.byNames(favorites.map((f) => f.channel)), await this.channels.byEpgIds(epg))
  }

  /** The active profile's favourites as they are in the current channel list, in the order they were starred. */
  async favoriteChannels(): Promise<ChannelEntity[]> {
    const first: ChannelEntity[] = []
    for (const list of (await this.found(await this.dao.favorites(await this.pid()))).values()) if (list.length > 0) first.push(list[0] as ChannelEntity)
    return distinctBy(first, (c) => c.id)
  }

  /**
   * Ids of every channel that shows a star for the active profile. Kotlin returns a cold Flow; this is one
   * StateFlow that follows the active profile and changes whenever its favourites do.
   */
  favoriteChannelIds(): StateFlow<ReadonlySet<number>> {
    if (this.favIds !== null) return this.favIds
    const out = new MutableStateFlow<ReadonlySet<number>>(new Set())
    this.favIds = out
    let stop: () => void = () => {}
    let round = 0
    const compute = async (profile: number, mine: number) => {
      const ids = new Set<number>()
      for (const list of (await this.found(this.dao.observeFavorites(profile).value)).values()) for (const c of list) ids.add(c.id)
      if (mine === round) out.value = ids
    }
    const follow = async () => {
      const mine = ++round
      stop()
      const profile = await this.pid()
      if (mine !== round) return
      stop = this.dao.observeFavorites(profile).subscribe(() => {
        void compute(profile, mine)
      })
      await compute(profile, mine)
    }
    this.profiles.active.subscribe(() => {
      void follow()
    })
    void follow()
    return out
  }

  /**
   * Stars or unstars a channel with all its copies: whichever copy a favourite was made on (the HD one
   * before channels were shown once), it goes. A new star is kept by the name of [copies]' first.
   * Given one channel, only the favourite that channel stands for is removed.
   */
  async toggleFavorite(copies: ChannelEntity | readonly ChannelEntity[]): Promise<void> {
    const profile = await this.pid()
    if (!Array.isArray(copies)) {
      const ch = copies as ChannelEntity
      let starred: FavoriteEntity | null = null
      for (const [f, list] of await this.found(await this.dao.favorites(profile))) {
        if (list.some((c) => c.id === ch.id)) { starred = f; break }
      }
      if (starred !== null) await this.unstar(profile, starred)
      else if (!isBlank(ch.search)) await this.star(profile, ch)
      return
    }
    const list = copies as readonly ChannelEntity[]
    const ids = new Set(list.map((c) => c.id))
    const starred: FavoriteEntity[] = []
    for (const [f, found] of await this.found(await this.dao.favorites(profile))) if (found.some((c) => ids.has(c.id))) starred.push(f)
    if (starred.length > 0) {
      for (const f of starred) await this.unstar(profile, f)
    } else {
      const ch = firstOrNull(list, (c) => !isBlank(c.search))
      if (ch !== null) await this.star(profile, ch)
    }
  }

  /** Titles never to suggest: anything this profile started or finished, and every thumbs down. */
  async hidden(): Promise<Set<string>> {
    const profile = await this.pid()
    const keys = new Set((await this.dao.begun(profile)).map((b) => b.titleKey))
    for (const r of await this.dao.ratings(profile)) if (!r.liked) keys.add(r.titleKey)
    return keys
  }

  async taste(): Promise<Taste> {
    const now = Date.now()
    const profile = await this.pid()
    // Per title: how much it was liked ([engagement]), when it was last watched, and whether it was finished.
    const byTitle = new Map<string, ProgressEntity[]>()
    const seen = new Set((await this.dao.begun(profile)).map((b) => b.titleKey))
    for (const p of await this.dao.recentProgress(profile, 300)) {
      if (!seen.has(p.titleKey)) continue
      const list = byTitle.get(p.titleKey)
      if (list) list.push(p)
      else byTitle.set(p.titleKey, [p])
    }
    const weight = new Map<string, number>()
    byTitle.forEach((rows, key) => weight.set(key, engagement(rows, now)))
    const ratings = await this.dao.ratings(profile)
    // A thumb says it outright, whatever was or was not watched of it.
    for (const r of ratings) weight.set(r.titleKey, r.liked ? f32(Math.max(weight.get(r.titleKey) ?? 0, 0) + f32(1.6)) : -1.5)
    for (const k of await this.dao.myList(profile)) if (!weight.has(k)) weight.set(k, 0.5)

    const order = javaHashOrder(Array.from(weight.keys()))
    const cards = await this.catalog.byKeys(order)
    const n = Genre.entries.length
    const pos = new Array<number>(n).fill(0)
    const neg = new Array<number>(n).fill(0)
    const partPos: number[][] = []
    for (let i = 0; i < DAYPARTS; i++) partPos.push(new Array<number>(n).fill(0))
    const partCount = new Array<number>(DAYPARTS).fill(0)
    const s = new Array<number>(Service.entries.length).fill(0)
    let films = 0
    let series = 0
    const years: Array<[number, number]> = []
    for (const key of order) {
      const w = weight.get(key) as number
      const c = cards.get(key)
      if (c === undefined) continue
      const gs = Genre.of(c.genres)
      const share = f32(f32(Math.abs(w)) / f32(Math.sqrt(Math.max(gs.length, 1))))
      for (const g of gs) {
        if (w > 0) pos[g.ordinal] = f32((pos[g.ordinal] as number) + share)
        else neg[g.ordinal] = f32((neg[g.ordinal] as number) + share)
      }
      if (w <= 0) continue
      for (const v of Service.of(c.services)) s[v.ordinal] = f32((s[v.ordinal] as number) + w)
      if (c.kind === KIND_MOVIE) films = f32(films + w)
      else series = f32(series + w)
      if (c.year !== null) years.push([c.year, w])
      const rows = byTitle.get(key)
      if (rows !== undefined) {
        let at = rows[0] as ProgressEntity
        for (const r of rows) if (r.updatedAt > at.updatedAt) at = r
        const part = daypart(new Date(at.updatedAt))
        for (const g of gs) (partPos[part] as number[])[g.ordinal] = f32(((partPos[part] as number[])[g.ordinal] as number) + share)
        partCount[part] = (partCount[part] as number) + 1
      }
    }
    const base = await orNull(() => this.catalog.genreShares())
    let sMax = 0
    for (const v of s) if (v > sMax) sMax = v
    if (sMax > 0) for (let i = 0; i < s.length; i++) s[i] = f32((s[i] as number) / sMax)
    const total = f32(films + series)
    let yw = 0
    for (const [, w] of years) yw += w
    const yearWeight = f32(yw)
    let era: [number, number] | null = null
    if (years.length >= 4 && yearWeight > 0) {
      let sum = 0
      for (const [y, w] of years) sum += f32(y * w)
      const mean = f32(f32(sum) / yearWeight)
      let vs = 0
      for (const [y, w] of years) vs += f32(f32(f32(y - mean) * f32(y - mean)) * w)
      const variance = f32(f32(vs) / yearWeight)
      era = [mean, coerceIn(f32(Math.sqrt(variance)), 4, 25)]
    }
    const liked = new Set(ratings.filter((r) => r.liked).map((r) => r.titleKey))
    const lastAt = new Map<string, number>()
    byTitle.forEach((rows, k) => lastAt.set(k, Math.max(...rows.map((r) => r.updatedAt))))
    const seedList: Seed[] = []
    for (const k of order) {
      const w = weight.get(k) as number
      if (!(w > f32(0.45))) continue
      const c = cards.get(k)
      if (c !== undefined && c.genres !== 0) seedList.push(new Seed(c, w, liked.has(k)))
    }
    const dropped: Array<[string, number]> = []
    for (const k of order) if ((weight.get(k) as number) < 0) dropped.push([k, weight.get(k) as number])
    const dislikedKeys = ratings.filter((r) => !r.liked).map((r) => r.titleKey)
    const again: string[] = []
    byTitle.forEach((rows, k) => {
      const w = weight.get(k) ?? 0
      const idle = now - (lastAt.get(k) as number)
      const done = rows.some((r) => isEpisode(r)) ? rows.filter((r) => r.finished).length >= 4 : rows.some((r) => r.finished)
      if (done && w > 0 && dislikedKeys.indexOf(k) < 0 && idle > (liked.has(k) ? 60 : 120) * 86_400_000) again.push(k)
    })
    return new Taste(
      genreAffinity(pos, neg, base), s,
      seen,
      new Set(dislikedKeys),
      // Best first: how much it was liked, with what was watched in the last weeks ahead of older favourites.
      sortedByDescending(seedList, (sd) => f32(sd.weight + (now - (lastAt.get(sd.card.key) ?? 0) < 21 * 86_400_000 ? f32(0.5) : 0))),
      dropped,
      // With little to go on this stays near 0: three films in a row do not make someone a film-only viewer.
      total > 0 ? f32(f32(f32(films - series) / total) * f32(total / f32(total + 4))) : 0,
      era,
      partPos.map((p, i) => ((partCount[i] as number) >= 4 ? genreAffinity(p, new Array<number>(n).fill(0), base) : null)),
      again,
      new Set(Array.from(byTitle.keys()).filter((k) => (weight.get(k) ?? 0) > 0 && now - (lastAt.get(k) ?? 0) < 30 * 86_400_000)),
    )
  }
}

/** `String.hashCode()` of the JVM (a 32-bit Int). */
export function javaStringHash(s: string): number {
  let h = 0
  for (let i = 0; i < s.length; i++) h = (Math.imul(31, h) + s.charCodeAt(i)) | 0
  return h
}

/**
 * The keys in the order a JVM `HashMap<String, _>` that got them one by one would list them: by bucket
 * (the string's hash with its high bits mixed in, in a table that doubles when it is three quarters full),
 * and in the order they came within a bucket.
 */
export function javaHashOrder(keys: readonly string[]): string[] {
  let cap = 16
  while (keys.length > cap * 0.75) cap *= 2
  const bucket = (k: string): number => {
    const h = javaStringHash(k)
    return ((h ^ (h >>> 16)) & (cap - 1)) >>> 0
  }
  const tagged = keys.map((k, i) => ({ k, i, b: bucket(k) }))
  return sortedWith(tagged, (a, b) => a.b - b.b || a.i - b.i).map((x) => x.k)
}

/**
 * Which channels of the current list each favourite stands for. A favourite is a channel name: every
 * channel carrying that name ([byName], the list sorted as on screen) is it. Only when no channel has the
 * name any more (another provider writes it differently) does the guide id decide, and then the first
 * channel with that id ([byEpgId]) is taken, not all its HD and 4K variants. Favourites without a channel are left out.
 */
/** A film by its picture of now: the one kept when it was played is wrong once the film turns out to be another. */
export function wideOf(p: ProgressEntity, c: Pick<Card, 'backdrop'>, still: string | null): string | null {
  return isEpisode(p) ? still ?? p.image ?? c.backdrop : c.backdrop ?? p.image
}

export function matchFavorites(
  favorites: readonly FavoriteEntity[], byName: readonly ChannelEntity[], byEpgId: readonly ChannelEntity[],
): Map<FavoriteEntity, ChannelEntity[]> {
  const names = groupBy(byName, (c) => c.search)
  const out = new Map<FavoriteEntity, ChannelEntity[]>()
  for (const f of favorites) {
    let list: ChannelEntity[] | undefined = names.get(f.channel)
    if (list === undefined && f.epgId !== null) {
      const id = f.epgId
      const c = firstOrNull(byEpgId, (x) => x.epgId === id)
      if (c !== null) list = [c]
    }
    if (list === undefined) continue
    out.set(f, list)
  }
  return out
}

/**
 * The episode to play and whether it is the one in progress. An episode this provider does not list
 * (it numbers a season differently, or dropped one) never sends the viewer back to the start of the
 * series: the first episode after that point is taken instead.
 */
export function resumeEpisode(eps: readonly EpisodeEntity[], season: number | null, number: number | null, doneSeason: number | null, doneNumber: number | null): [EpisodeEntity, boolean] {
  const at = (e: EpisodeEntity) => episodeAt(e.season, e.number)
  if (season !== null && number !== null) {
    const same = firstOrNull(eps, (e) => e.season === season && e.number === number)
    if (same !== null) return [same, true]
    const after = firstOrNull(eps, (e) => at(e) > season * 100_000 + number)
    if (after !== null) return [after, false]
  }
  if (doneSeason !== null && doneNumber !== null) {
    const after = firstOrNull(eps, (e) => at(e) > doneSeason * 100_000 + doneNumber)
    if (after !== null) return [after, false]
  }
  return [eps[0] as EpisodeEntity, false]
}

/** An episode's place in the order of its series. */
export function episodeAt(season: number, number: number): number {
  return season * 100_000 + number
}

function rowAt(p: ProgressEntity): number {
  return episodeAt(p.season ?? 0, p.number ?? 0)
}

/** Watched, or a part of it; not one only put ready to go on with. */
function begun(p: ProgressEntity): boolean {
  return p.finished || p.positionMs > 0
}

function listOf(e: EpisodeEntity | readonly EpisodeEntity[]): readonly EpisodeEntity[] {
  return Array.isArray(e) ? (e as readonly EpisodeEntity[]) : [e as EpisodeEntity]
}

/** This many series are asked for new episodes after every refresh, and as many of those watched longer ago. */
const ALWAYS_ASKED = 40
const FOLLOWED = 400

/**
 * Something may have come in for a series since its episodes were asked for at [detailAt] (ms): the provider says
 * when that was ([addedTs], seconds), or says nothing (0), and then it is asked once a week.
 */
export function mayHaveMore(addedTs: number, detailAt: number, now: number): boolean {
  return addedTs > 0 ? addedTs * 1000 > detailAt : now - detailAt > 7 * 86_400_000
}

/**
 * What to save so that the episodes [ids] are again as in [before], given the [rows] there are now. One that had no
 * row keeps an empty one: other devices know of the checkmark, and have to hear that it is gone. The next episode that
 * was put ready meanwhile is no longer next.
 */
export function putBackRows(rows: readonly ProgressEntity[], before: readonly ProgressEntity[], ids: ReadonlySet<string>): ProgressEntity[] {
  const had = new Map(before.map((p) => [p.contentId, p]))
  const now = Clock.after(rows.reduce((at, p) => Math.max(at, p.changedAt), 0))
  const out: ProgressEntity[] = []
  for (const r of rows) {
    const old = had.get(r.contentId)
    if (!ids.has(r.contentId)) {
      if (old === undefined && !begun(r) && r.updatedAt > 0) out.push({ ...r, updatedAt: 0 })
    } else if (old === undefined) {
      if (begun(r) || r.updatedAt > 0) out.push({ ...r, positionMs: 0, finished: false, updatedAt: 0, changedAt: now, markedAt: now })
    } else if (r.finished !== old.finished || r.positionMs !== old.positionMs || r.durationMs !== old.durationMs || r.updatedAt !== old.updatedAt) {
      out.push({ ...old, changedAt: now, markedAt: now })
    }
  }
  return out
}

/** Of the [rows] of one series: the episode furthest in it that was seen to the end. */
export function furthestSeen(rows: readonly ProgressEntity[]): ProgressEntity | null {
  return maxByOrNull(rows.filter((p) => p.finished), rowAt)
}

/** The episode seen to the end most lately; ticked off at the same moment, the furthest of those. */
function lastSeen(rows: readonly ProgressEntity[]): ProgressEntity | null {
  let last: ProgressEntity | null = null
  for (const p of rows) if (p.finished && (last === null || p.updatedAt > last.updatedAt || (p.updatedAt === last.updatedAt && rowAt(p) > rowAt(last)))) last = p
  return last
}

/**
 * The last of [eps] when the viewer has seen them all and is not watching any of it again; else null. There is
 * nothing to go on with then, and that is not the same as being at the first episode.
 */
export function seenAll(eps: readonly EpisodeEntity[], rows: readonly ProgressEntity[]): EpisodeEntity | null {
  if (inProgress(rows) !== null) return null
  const seen = lastSeen(rows)
  const last = eps[eps.length - 1]
  return seen !== null && last !== undefined && episodeAt(last.season, last.number) <= rowAt(seen) ? last : null
}

/** Far enough to count as seen: the credits. */
function atEnd(positionMs: number, durationMs: number): boolean {
  return durationMs > 0 && (positionMs >= durationMs * 0.93 || (durationMs - positionMs < 120_000 && durationMs > 600_000))
}

/** Opened, but left within five minutes (or a quarter, of something short). */
function glimpsed(positionMs: number, durationMs: number): boolean {
  return positionMs > 0 && positionMs < (durationMs > 0 ? Math.min(Math.trunc(durationMs / 4), 300_000) : 300_000)
}

/** Seen before, and being watched again: it keeps its checkmark, and its place is somewhere before the end. */
export function rewatching(p: ProgressEntity): boolean {
  return p.finished && p.durationMs > 0 && !atEnd(p.positionMs, p.durationMs)
}

/** Where playing it goes on; what was seen to the end starts over. */
export function resumeMs(p: ProgressEntity): number {
  return p.finished && !rewatching(p) ? 0 : p.positionMs
}

/**
 * What the viewer is in the middle of, from all the [rows] of one title; null when that is nothing.
 *
 * A series goes on after the furthest episode seen. An episode from before that point (or that one itself, being
 * watched again) counts only when it was watched since, and for more than a look: opening an old episode for a
 * moment does not move the viewer back there. Watching on from there does, as then the episode before it was seen
 * since as well.
 */
export function inProgress(rows: readonly ProgressEntity[]): ProgressEntity | null {
  // Every checkmark taken off again: as if it was never watched.
  if (!rows.some(begun)) return null
  const far = furthestSeen(rows)
  const ahead = (p: ProgressEntity) => far === null || rowAt(p) > rowAt(far)
  const open = rows.filter((p) =>
    p.finished ? rewatching(p) && far !== null && p.updatedAt >= far.updatedAt : far === null || ahead(p) || p.updatedAt > far.updatedAt)
  const meant = (p: ProgressEntity): boolean => {
    if (p.finished || !glimpsed(p.positionMs, p.durationMs)) return true
    const previous = maxByOrNull(rows.filter((it) => rowAt(it) < rowAt(p)), rowAt)
    return previous !== null && previous.finished && far !== null && previous.updatedAt >= far.updatedAt
  }
  const latest = maxByOrNull(open.filter(meant), (p) => p.updatedAt) ?? maxByOrNull(open.filter(ahead), (p) => p.updatedAt)
  if (latest === null) return null
  // Several still to begin (checkmarks taken off by hand): the first of them.
  if (latest.positionMs > 0 || !ahead(latest)) return latest
  return minByOrNull(open.filter((p) => p.positionMs === 0 && ahead(p)), rowAt) ?? latest
}

/** Untouched for three months: no longer something you are in the middle of. */
export const CONTINUE_MAX_AGE_MS = 90 * 24 * 3600 * 1000

export function freshInContinue(rows: readonly ProgressEntity[], now: number): ProgressEntity[] {
  return rows.filter((p) => now - p.updatedAt < CONTINUE_MAX_AGE_MS)
}

/** [rows] without the titles in [hidden] (title → when it was taken out), unless watched again after that. */
export function shownInContinue(rows: ProgressEntity[], hidden: ReadonlyMap<string, number>): ProgressEntity[] {
  if (hidden.size === 0) return rows
  return rows.filter((p) => {
    const at = hidden.get(p.titleKey)
    return at === undefined ? true : p.updatedAt > at
  })
}
