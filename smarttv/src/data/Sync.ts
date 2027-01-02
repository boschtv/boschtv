import { t } from '../ui/Texts'
import { Categories, CategoryInfo, ChannelGroup, ContentPrefs, Flags, Genre, ProviderProfile, Use } from '../core/Taxonomy'
import { Cameras } from '../core/Cameras'
import { ChannelCopies } from '../core/ChannelCopies'
import { ChannelKind, ChannelKinds } from '../core/ChannelKind'
import { Country } from '../core/Country'
import { JsonObj } from '../core/Json'
import { Language } from '../core/Language'
import { Mark, Tags, Titles } from '../core/Text'
import { maskAnd, maskHas, maskOr } from '../core/Kt'
import { MutableStateFlow } from '../kit/flow'
import { distinctBy, sortedBy } from '../kit/collections'
import { isBlank, toIntOrNull } from '../kit/strings'
import { Cancelled, TimeSlicer } from '../kit/scope'
import { Watching } from './Watching'
import { WrongNumbers } from './WrongNumbers'
import type { AppDatabase } from './db/AppDatabase'
import {
  ChannelEntity, KIND_MOVIE, KIND_SERIES, TitleCore, fingerprint,
  type ChannelGroupEntity, type TitleEntity,
} from './db/Entities'
import { AuthException, type Source, type XtreamClient } from './xtream/Xtream'
import type { Prefs } from './Prefs'
import { COPY, MAIN, SAME } from './Catalog'
import type { OtherWriter } from './OtherTitles'
import { FOR_CHILDREN, type ListedReal, realNames } from './SeriesName'

/**
 * How the catalog update reads the provider's lists: names, labels, languages, genres, versions. Raise it
 * when a change makes the same list come out differently, so every TV redoes its catalog right after
 * updating the app instead of at its next regular update (within a few hours). CatalogFormatTest fails
 * when the reading changes and this number did not.
 */
export const CATALOG_FORMAT = 10

/**
 * Catalogs stored before this one can still have the description and picture of the film that was listed under
 * another one's number ("Avengers: Doomsday" with those of "Avengers: Endgame Encore").
 */
const PARTED_CLEANLY = 9

export class SyncIdle {
  readonly kind = 'idle'
}

/** [shown]: asked for by the viewer (Settings), so its progress shows on every screen; a background update shows nowhere but Settings. */
export class SyncRunning {
  readonly kind = 'running'
  constructor(
    readonly progress: number,
    readonly message: string,
    readonly shown: boolean = false,
  ) {}
}

export class SyncFailed {
  readonly kind = 'failed'
  constructor(readonly message: string) {}
}

/** Kotlin's sealed `SyncState`: `SyncState.Idle`, `new SyncState.Running(..)`, `s instanceof SyncState.Failed`. */
export const SyncState = { Idle: new SyncIdle(), Running: SyncRunning, Failed: SyncFailed }
export type SyncState = SyncIdle | SyncRunning | SyncFailed

/** What Kotlin's `Result<Unit>` tells the caller of [SyncManager.sync]. */
export interface SyncResult {
  readonly isSuccess: boolean
  readonly isFailure: boolean
  readonly error: unknown | null
}

/**
 * Films that are listed twice because the provider's subtitled and dubbed copies disagree by one year ("V for
 * Vendetta" 2005 and 2006). [marks]: per key ("m:n:v for vendetta:2005") what its copies are. Only two of
 * one name, a year apart, the one all subtitled and the other all dubbed: that is one film in two ways, while
 * two subtitled ones may well be a film and its remake. Gives the earlier key and the later one.
 */
export function yearApart(marks: ReadonlyMap<string, ReadonlySet<Mark | null>>): [string, string][] {
  const byName = new Map<string, string[]>()
  marks.forEach((_of, key) => {
    if (key.indexOf('m:n:') !== 0) return
    const name = key.slice(0, key.lastIndexOf(':'))
    const keys = byName.get(name)
    if (keys) keys.push(key)
    else byName.set(name, [key])
  })
  const year = (key: string): number => toIntOrNull(key.slice(key.lastIndexOf(':') + 1)) ?? 0
  const all = (key: string, mark: Mark): boolean => (marks.get(key) as ReadonlySet<Mark | null>).size === 1 && (marks.get(key) as ReadonlySet<Mark | null>).has(mark)
  const out: [string, string][] = []
  byName.forEach((keys) => {
    if (keys.length !== 2) return
    const [a, b] = sortedBy(keys, year) as [string, string]
    if (year(a) > 0 && year(b) === year(a) + 1 && ((all(a, Mark.SUB) && all(b, Mark.DUB)) || (all(a, Mark.DUB) && all(b, Mark.SUB)))) out.push([a, b])
  })
  return out
}

/** A film/series while it is being merged across provider categories. */
class Candidate {
  /** The title's other listings, with what they are; turned into its versions once every listing has been seen. */
  readonly copies: Listing[] = []
  /** Another film was listed under this one's number and has been taken out. */
  parted = false

  constructor(
    public key: string,
    readonly kind: number,
    public sourceId: number,
    public name: string,
    public year: number | null,
    public poster: string | null,
    public container: string | null,
    public addedTs: number,
    public rating: number,
    public lang: number,
    public genres: number,
    public services: number,
    public flags: number,
    public topRank: number,
    public dubbed: boolean,
    public quality: string | null,
    public plot: string | null,
    public backdrop: string | null,
    /** Its category or its own name says which language it is for (a "MULTI" listing says nothing). */
    public labelled: boolean = true,
    /** The language exactly: Flemish and Dutch both count as [lang] 0, but are not the same listing. */
    public exact: Language = Language.DUTCH,
    /** The provider's own subtitles or sound on this copy, in [exact]. */
    public mark: Mark | null = null,
    /** The provider says it carries several languages ("MULTI"). */
    public multi: boolean = false,
  ) {}

  // Lowest wins, in this order: the viewer's languages as they put them; a listing made for that language
  // before one that names none ("MULTI" carries every dub at once, is several times heavier and its
  // subtitles are a guess), whatever its quality; then undubbed before dubbed; then plain before 4K/HEVC.
  get score(): number {
    return listingScore(this.lang, this.labelled, this.dubbed, this.quality)
  }

  copied(): Candidate {
    const c = new Candidate(
      this.key, this.kind, this.sourceId, this.name, this.year, this.poster, this.container, this.addedTs, this.rating, this.lang,
      this.genres, this.services, this.flags, this.topRank, this.dubbed, this.quality, this.plot, this.backdrop,
      this.labelled, this.exact, this.mark, this.multi,
    )
    c.copies.push(...this.copies)
    return c
  }

  listing(): Listing {
    return new Listing(
      this.sourceId, this.exact, this.labelled, this.quality, this.mark, this.lang, this.dubbed && this.mark === null,
      this.kind === KIND_MOVIE ? this.container : null, this.multi,
    )
  }
}

/** Which of a title's listings is shown and played; lowest wins. [lang]: the step in the viewer's languages. */
export function listingScore(lang: number, labelled: boolean, dubbed: boolean, quality: string | null): number {
  return lang * 100 + (labelled ? 0 : 50) + (dubbed ? 10 : 0) + (quality !== null ? 4 : 0)
}

/**
 * One listing of a title: [language] exactly, [quality] null for plain, [mark] the provider's own subtitles
 * or sound in that language, [dubbed] a copy that calls itself dubbed in Dutch, [lang] the step in the
 * viewer's languages, [container] a film's file type, [multi] a copy the provider marks "MULTI".
 */
export class Listing {
  constructor(
    readonly id: number,
    readonly language: Language,
    readonly labelled: boolean,
    readonly quality: string | null,
    readonly mark: Mark | null = null,
    readonly lang: number = 0,
    readonly dubbed: boolean = false,
    readonly container: string | null = null,
    readonly multi: boolean = false,
  ) {}

  /** What it is watched in, for the version list: "en", "dub:fa" (Persian sound), "sub:fa" (Persian subtitles in the picture). */
  get token(): string {
    return this.mark === Mark.DUB ? `dub:${this.language.token}` : this.mark === Mark.SUB ? `sub:${this.language.token}` : this.language.token
  }

  alike(o: Listing): boolean {
    return this.language === o.language && this.mark === o.mark
  }

  /** A data class: equal when every field is. */
  equals(o: Listing): boolean {
    return (
      this.id === o.id && this.language === o.language && this.labelled === o.labelled && this.quality === o.quality &&
      this.mark === o.mark && this.lang === o.lang && this.dubbed === o.dubbed && this.container === o.container && this.multi === o.multi
    )
  }
}

/** The line that says what the main listing itself is, when its place in the viewer's order does not: "fa", "sub:fa", "multi". */
function mainLine(main: Listing): string[] {
  const what = main.mark !== null || (main.lang > 0 && main.language !== Language.ENGLISH) ? main.token : main.multi ? 'multi' : null
  return what !== null ? [`${main.id};;${MAIN};${what}`] : []
}

/** The qualities sharper than a plain listing, best first. */
export const SHARPER: readonly string[] = ['Dolby Vision', '4K']

/**
 * The alts lines of a series: a listing in exactly the same language that is sharper ("4K", "Dolby Vision")
 * is offered as a choice, labelled with its quality; every other listing is a [COPY] the player may fall
 * back on when an episode arrives too slowly, and that can be picked in the player's version list. A copy
 * says what it is next to the one that plays ([copyDesc]): "en 4K", "multi", or nothing (the same, elsewhere).
 */
export function seriesAlts(main: Listing, others: readonly Listing[], max: number): string[] {
  const choices: Listing[] = !main.labelled
    ? []
    : distinctBy(
        sortedBy(
          others.filter((it) => it.labelled && it.alike(main) && it.quality !== null && SHARPER.indexOf(it.quality) >= 0 && it.quality !== main.quality),
          (it) => (it.quality === 'Dolby Vision' ? 0 : 1),
        ),
        (it) => it.quality,
      ).filter((it) => it.id !== main.id)
  const rest = distinctBy(others.filter((it) => !choices.some((c) => c.equals(it)) && it.id !== main.id), (it) => it.id)
  return mainLine(main)
    .concat(choices.map((it) => `${it.id};;${it.quality}`))
    .concat(rest.slice(0, Math.max(max - choices.length, 0)).map((it) => `${it.id};;${COPY};${copyDesc(it, main)}`))
}

/**
 * A film's alts lines: the first copy in each other language the viewer follows ("en"), dubbed or with the
 * provider's subtitles ("dub:fa", "sub:fa"), or in another quality ("4K") is a version to choose; every
 * other file stays available in the player's version list as a [COPY] that says what it is, at most [max].
 *
 * A sharper version gets ";same" when it comes from a listing made for exactly the language of the one that
 * plays: the same subtitles, so it may play first. A "MULTI" listing or another language never does.
 *
 * Between languages that keep a film's own sound ([Language.keepsSound]) the other one is no choice but a [COPY]: a
 * button "English audio" next to a Dutch copy that is in English as well says nothing. Not for [children]'s films,
 * which are dubbed there too, often without saying so.
 */
export function filmAlts(main: Listing, others: readonly Listing[], max: number, children = false): string[] {
  const lines = new Map<string, string>()
  let copies = 0
  for (const c of distinctBy(others.filter((it) => it.id !== main.id), (it) => it.id)) {
    let label: string | null = null
    if (c.lang > main.lang || (c.mark !== null && c.mark !== main.mark)) label = c.token
    // Beside a copy with the provider's own sound or subtitles: the film as it was made.
    else if (c.mark === null && main.mark !== null) label = 'original'
    else if (c.dubbed) label = 'dub'
    // Several languages in one file, as the provider says itself: named like that.
    const multi = label === null && c.multi
    const file = `${c.id};${c.container ?? ''}`
    // A film in another language is a choice in its plain form; its other qualities are copies of it.
    const choice = label === null ? (!multi || (c.quality !== null && SHARPER.indexOf(c.quality) >= 0) ? c.quality : null) : label === 'dub' || (c.quality === null && !c.dubbed) ? label : null
    if (choice !== null && !lines.has(choice)) {
      const same = SHARPER.indexOf(choice) >= 0 && main.labelled && c.labelled && c.alike(main)
      const sameSound = !children && choice === c.language.token && main.labelled && main.mark === null && !main.dubbed && main.language.keepsSound && c.language.keepsSound
      lines.set(choice, sameSound ? `${file};${COPY};${choice}` : `${file};${choice}` + (same ? `;${SAME}` : multi ? ';multi' : ''))
    } else if (copies < max) {
      copies++
      lines.set(`${COPY}:${c.id}`, `${file};${COPY};` + [multi ? 'multi' : label, label !== 'dub' ? c.quality : null].filter((x) => x !== null).join(' '))
    }
  }
  return mainLine(main).concat(Array.from(lines.values()))
}

/** What a copy is next to the listing that plays: its language when another ("en", "dub:fa", "multi"), its quality. */
export function copyDesc(l: Listing, main: Listing): string {
  let what: string | null
  if (l.multi) what = 'multi'
  // The provider does not say what it is, and nor do we.
  else if (!l.labelled) what = main.labelled ? 'other' : null
  else if (l.alike(main) && main.labelled) what = null
  else what = l.token
  return [what, l.quality].filter((x) => x !== null).join(' ')
}

/** How much of a list of unknown length is in after [n] titles, as far as progress goes: never quite all of it. */
export function listPart(n: number): number {
  return n / (n + 20_000)
}

/** What a country chosen for its sport only keeps. */
const SPORT_KINDS: ReadonlyArray<ChannelKind | null> = [ChannelKind.SPORT, ChannelKind.EVENTS]

/** What the channel update came to: the channels kept, from how many of the provider's groups, and whether anything changed. */
interface LiveResult {
  readonly channels: number
  readonly groups: number
  readonly changed: boolean
}

/** How many spare copies of a title are kept. */
export const MAX_COPIES = 4

/** Whole numbers the way `NumberFormat.getIntegerInstance()` writes them for this TV's language. */
export function formatInt(n: number): string {
  try {
    return n.toLocaleString()
  } catch (_e) {
    return String(n)
  }
}

/** A row of the catalog compared with another: every column equal (Kotlin's data class `==`). */
function sameRow(a: object, b: object): boolean {
  const x = a as Record<string, unknown>
  const y = b as Record<string, unknown>
  const keys = Object.keys(x)
  if (keys.length !== Object.keys(y).length) return false
  for (const k of keys) if (x[k] !== y[k]) return false
  return true
}

function sameRows(a: readonly object[], b: readonly object[]): boolean {
  if (a.length !== b.length) return false
  for (let i = 0; i < a.length; i++) if (!sameRow(a[i] as object, b[i] as object)) return false
  return true
}

/** The screen gets a turn after this many items at the latest, whatever the clock says (a test has no screen). */
const SLICE_ITEMS = 2000

export class SyncManager {
  readonly state = new MutableStateFlow<SyncState>(SyncState.Idle)
  /** Bumped whenever the catalog changed, so screens know to reload. */
  readonly version = new MutableStateFlow(0)
  private locked = false
  /** Updates that wait for the running one, in order. */
  private readonly waiting: Array<() => void> = []
  private shown = false
  // Kotlin runs the update on its own low-priority thread (`background`); there are no threads here, so every
  // long loop gives the screen a turn with a TimeSlicer instead. Those turns take time of their own, so there are
  // fewer while the viewer waits for the update ([budget]).
  /** The viewer is waiting for this update: they asked for it, or there is no catalog yet. */
  private urgent = false
  private toldAt = 0

  constructor(
    private readonly db: AppDatabase,
    private readonly client: XtreamClient,
    private readonly prefs: Prefs,
    private readonly onChanged: () => void = () => {},
  ) {}

  /**
   * Full refresh. The old catalog stays usable until the new one is completely in; only titles that
   * changed are written. Once started it is finished, also when something starts playing: it runs at
   * low priority and is mostly a download, so starting it over later would only cost more. [shown]:
   * the viewer asked for it, so its progress shows on every screen.
   */
  async sync(src: Source, shown: boolean = false, queue: boolean = false): Promise<SyncResult> {
    if (this.locked) {
      // [queue]: the running update reads the choices as they were, so new ones need their own after it.
      if (!queue) return { isSuccess: true, isFailure: false, error: null }
      await new Promise<void>((go) => this.waiting.push(go)) // the one before hands over the lock
    }
    this.locked = true
    try {
      this.shown = shown
      let changed: boolean
      try {
        changed = await this.run(src)
      } catch (e) {
        if (e instanceof Cancelled) throw e
        const message = e instanceof Error ? e.message : String(e)
        if (e instanceof AuthException) await this.prefs.setProblem(message)
        this.state.value = new SyncState.Failed(message !== '' ? message : t('sync_failed'))
        return { isSuccess: false, isFailure: true, error: e }
      }
      this.state.value = SyncState.Idle
      // Nothing new: the screens keep what they show, nothing rebuilds.
      if (changed) {
        this.onChanged()
        this.version.value = this.version.value + 1
      }
      return { isSuccess: true, isFailure: false, error: null }
    } finally {
      const next = this.waiting.shift()
      if (next) next()
      else this.locked = false
    }
  }

  /**
   * A provider sometimes answers with a stripped list (no posters, no TMDB ids), seen when the line was
   * busy elsewhere. Storing that would blank the artwork and duplicate titles, so the update is dropped
   * and the catalog we have stays. Judged by the titles that are stored already, not a fixed limit: a
   * provider that always lacks many posters keeps working; only posters that suddenly go missing are
   * refused. Titles that are new say nothing: a language just chosen may come with few posters.
   */
  private async complete(items: readonly Candidate[], kind: number, stored: ReadonlyMap<string, number>): Promise<void> {
    const known = items.filter((it) => stored.has(it.key))
    if (known.length < 500) return // the first update, or too few to tell
    const lacked = new Set(await this.db.catalog().withoutPoster(kind))
    const percent = (blank: (it: Candidate) => boolean): number => Math.floor((known.filter(blank).length * 100) / known.length)
    const before = percent((it) => lacked.has(it.key))
    const now = percent((it) => it.poster === null || isBlank(it.poster))
    if (now > before + 25) throw new Error(t('incomplete_list'))
  }

  /**
   * The provider gave no titles of this [kind] at all, or no categories to put them in. Providers do that when a
   * line is busy, so what is stored counts as [seen] and stays; the rest of the update goes on.
   */
  private keepStored(kind: number, stored: ReadonlyMap<string, number>, seen: Set<string>): Candidate[] {
    const prefix = kind === KIND_MOVIE ? 'm:' : 's:'
    stored.forEach((_h, key) => {
      if (key.indexOf(prefix) === 0) seen.add(key)
    })
    return []
  }

  private step(p: number, msg: string): void {
    this.state.value = new SyncState.Running(p, msg, this.shown)
  }

  /** Milliseconds of work between two turns of the screen; never at the cost of what plays. */
  private readonly budget = (): number => (this.urgent && !Watching.active ? 40 : 12)

  /** How far a step is that runs [from] one point [to] another, a few times a second. */
  private within(from: number, to: number, part: number, msg: () => string): void {
    const now = Date.now()
    if (now - this.toldAt < 300) return
    this.toldAt = now
    this.step(from + (to - from) * part, msg())
  }

  /** "Fetching movies… 24,000": how many a list has is only known at its end, so it slows down towards the next step. */
  private fetched(from: number, to: number, msg: 'step_movies' | 'step_series' | 'step_channels'): (n: number) => void {
    return (n) => {
      if (n % 100 === 0) this.within(from, to, listPart(n), () => `${t(msg)} ${formatInt(n)}`)
    }
  }

  /** @return whether anything in the catalog changed. */
  private async run(src: Source): Promise<boolean> {
    this.urgent = this.shown || (await this.db.catalog().titleCount()) === 0
    this.step(0.02, t('step_connect'))
    const account = await this.client.account(src)
    await this.prefs.saveAccount(account)
    if (!account.active) throw new AuthException(account.message)
    const content = await this.prefs.contentNow()
    const gen = Date.now()
    await this.prefs.markSyncStarted()
    const slice = new TimeSlicer(this.budget)
    // What is stored now, by fingerprint: unchanged titles are not written again.
    const stored = new Map<string, number>()
    const hashes = await this.db.catalog().hashes()
    for (let i = 0; i < hashes.length; i++) {
      if (i % SLICE_ITEMS === 0 && slice.due()) await slice.rest()
      const h = hashes[i] as { key: string; coreHash: number }
      stored.set(h.key, h.coreHash)
    }
    const seen = new Set<string>()
    const cleanParted = (await this.prefs.catalogFormat()) < PARTED_CLEANLY
    // Titles stored under their TMDB number, by kind, name and year: a list that leaves the number out
    // (providers do, now and then) keeps them under the same key instead of making them new titles.
    const known = new Map<string, string>()
    ;(await this.db.catalog().withTmdbKey()).forEach((it) => {
      const id = `${it.key[0]}|${it.search}|${it.year ?? 0}`
      known.set(id, known.has(id) ? '' : it.key) // two titles alike: not guessed
    })
    let changed = 0

    this.step(0.06, t('step_categories'))
    const vodCats = await this.client.categories(src, 'get_vod_categories')
    const seriesCats = await this.client.categories(src, 'get_series_categories')
    const liveCats = await this.client.categories(src, 'get_live_categories')
    // How does this provider write its catalog? Decided once, before anything is classified.
    const profile = ProviderProfile.of(vodCats.concat(seriesCats).map((it) => it.name), liveCats.map((it) => it.name))
    const liveInfo = new Map<string, ChannelGroup>()
    liveCats.forEach((c) => liveInfo.set(c.id, Categories.live(c.name)))
    const vodInfo = new Map<string, CategoryInfo>()
    vodCats.forEach((c) => vodInfo.set(c.id, Categories.classify(c.name, content, profile)))
    const seriesInfo = new Map<string, CategoryInfo>()
    seriesCats.forEach((c) => seriesInfo.set(c.id, Categories.classify(c.name, content, profile)))

    // What there is to choose from in Settings, the provider's own languages first.
    const languages = new Map<Language, number>()
    this.step(0.12, t('step_movies'))
    const movies = (await this.collect(src, 'get_vod_streams', KIND_MOVIE, vodInfo, content, profile, known, languages, this.fetched(0.12, 0.5, 'step_movies'), (it) => this.complete(it, KIND_MOVIE, stored))) ?? this.keepStored(KIND_MOVIE, stored, seen)
    this.step(0.5, t('step_save_movies'))
    changed += await this.store(movies, gen, stored, seen, cleanParted, (part) => this.within(0.5, 0.55, part, () => t('step_save_movies')))
    changed += await this.storeOthers(KIND_MOVIE, gen, stored, seen)

    this.step(0.55, t('step_series'))
    const series = (await this.collect(src, 'get_series', KIND_SERIES, seriesInfo, content, profile, known, languages, this.fetched(0.55, 0.82, 'step_series'), (it) => this.complete(it, KIND_SERIES, stored))) ?? this.keepStored(KIND_SERIES, stored, seen)
    if (languages.size > 0) await this.prefs.saveLanguageCounts(languages)
    this.step(0.82, t('step_save_series'))
    changed += await this.store(series, gen, stored, seen, cleanParted, (part) => this.within(0.82, 0.86, part, () => t('step_save_series')))
    changed += await this.storeOthers(KIND_SERIES, gen, stored, seen)

    this.step(0.86, t('step_channels'))
    const live = await this.syncChannels(src, liveCats.map((it) => it.id), liveInfo, gen, content, profile, this.fetched(0.86, 0.97, 'step_channels'))

    this.step(0.97, t('step_finish'))
    // Gone from the provider: no longer shown. Only now, with both lists completely in.
    const gone: string[] = []
    stored.forEach((_h, key) => {
      if (!seen.has(key)) gone.push(key)
    })
    if (gone.length > 0) {
      const added: string[] = []
      seen.forEach((key) => {
        if (!stored.has(key)) added.push(key)
      })
      await this.carryOver(gone, added)
    }
    // Kotlin does these in one transaction; the memory tables have none, and nothing in between waits for the network.
    for (let i = 0; i < gone.length; i += 500) {
      const part = gone.slice(i, i + 500)
      await this.db.catalog().deleteTitles(part)
      await this.db.catalog().deleteEpisodesOf(part)
      if (slice.due()) await slice.rest()
    }
    await this.db.catalog().refreshGenres()
    await this.db.channels().gatherProgrammes(live.changed ? gen : null)
    if (live.changed) await this.db.channels().pruneChannels(gen)
    await this.db.channels().pruneProgrammes(Date.now() - 6 * 3600_000, Date.now() - 8 * 86_400_000)
    await this.prefs.markSynced(CATALOG_FORMAT)
    await this.prefs.saveSyncReport(
      this.report(profile, Array.from(vodInfo.values()).concat(Array.from(seriesInfo.values())), live, liveInfo.size, movies.concat(series)),
    )
    return changed > 0 || gone.length > 0 || live.changed
  }

  /** "1,204 of 1,402 categories used · 92% with a genre · …" for Settings. */
  private report(profile: ProviderProfile, vod: readonly CategoryInfo[], live: LiveResult, groups: number, titles: readonly Candidate[]): string {
    const used = vod.filter((it) => it.lang !== null).length + live.groups
    let withGenreCount = 0
    for (const it of titles) if (it.genres !== 0) withGenreCount++
    const withGenre = titles.length === 0 ? 0 : Math.floor((withGenreCount * 100) / titles.length)
    const services = vod.filter((it) => it.lang !== null && it.services !== 0).length
    const out: string[] = []
    out.push(t('report_categories', formatInt(used), formatInt(vod.length + groups)))
    out.push(t(profile.labelsLanguages ? 'report_langs' : 'report_no_langs'))
    out.push(t('report_titles', formatInt(titles.length), withGenre))
    out.push(t('report_channels', formatInt(live.channels)))
    if (services === 0) out.push(t('report_no_services'))
    return out.join(' · ')
  }

  /**
   * The provider's titles of one kind that the viewer wants to see; null when it gave none at all. [languages]
   * counts all of them by language, also those the viewer does not follow: these go in [OtherTitles] by themselves,
   * once [check] has found nothing wrong with the list.
   */
  private async collect(
    src: Source, action: string, kind: number, cats: ReadonlyMap<string, CategoryInfo>, content: ContentPrefs, profile: ProviderProfile, known: ReadonlyMap<string, string>,
    languages: Map<Language, number>, onItem: (n: number) => void, check: (items: readonly Candidate[]) => Promise<void>,
  ): Promise<Candidate[] | null> {
    const rest = await this.db.others.writer(kind)
    try {
      const found = await this.read(src, action, kind, cats, content, profile, known, languages, onItem, rest)
      if (found !== null) {
        await check(found)
        await rest.commit()
      }
      return found
    } finally {
      await rest.drop()
    }
  }

  private async read(
    src: Source, action: string, kind: number, cats: ReadonlyMap<string, CategoryInfo>, content: ContentPrefs, profile: ProviderProfile, known: ReadonlyMap<string, string>,
    languages: Map<Language, number>, onItem: (n: number) => void, rest: OtherWriter,
  ): Promise<Candidate[] | null> {
    const out = new Map<string, Candidate>()
    // The films with more than one name under their number, each name by itself: they may be two films.
    const names = new Map<string, Candidate[]>()
    const topCounters = new Map<string, number>()
    const prefix = kind === KIND_MOVIE ? 'm' : 's'
    // "NL┃ 4K SERIES": what the category says about quality counts when the name itself says nothing.
    const catQuality = new Map<string, string | null>()
    let read = 0
    const given = await this.client.forEach(src, action, [], (o) => {
      onItem(++read)
      const catId = o.str('category_id')
      if (catId === null) return
      const cat = cats.get(catId)
      if (!cat) return
      const raw = o.str('name')
      if (raw === null) return
      const tag = Tags.of(raw)
      const said = Tags.language(tag)
      // "Hercai ˢᵘᵇ" among the Turkish series: watched in Persian. Only where the group carries no label itself.
      const mark = cat.open && profile.base !== null ? Mark.of(raw) : null
      if (o.bool('is_adult')) return
      const spoken = mark !== null ? profile.base : said ?? cat.spoken
      if (spoken !== null && spoken.selectable) languages.set(spoken, (languages.get(spoken) ?? 0) + 1)
      let use: Use | null
      if (mark !== null && cat.mark === null) use = Categories.use(said ?? cat.language, mark, content, profile)
      else if (cat.lang === null) use = null
      // The category says nothing about language: the title's own label decides ("NL: Dune", "DE Dune").
      else if (!cat.labelled && said !== null) use = Categories.use(said, null, content, profile)
      else use = new Use(cat.lang, cat.language, cat.mark)
      const id = kind === KIND_MOVIE ? o.long('stream_id') : o.long('series_id')
      if (id === null) return
      const clean = Titles.clean(raw, cat.ranked)
      const releasedText = o.str('releaseDate') ?? o.str('release_date') ?? o.str('year')
      const released = releasedText === null ? null : toIntOrNull(releasedText.slice(0, 4))
      const year = clean.year ?? released
      // A long-running series is listed per season ("Goede Tijden, Slechte Tijden (2026)"): the year it
      // started is the earlier one, and that is what decides whether it counts as new.
      const shownYear = kind === KIND_SERIES && year !== null && released !== null && released >= 1900 && released <= year ? released : year
      const tmdb = Titles.tmdbId(o.str('tmdb')) ?? Titles.tmdbId(o.str('tmdb_id'))
      let quality = clean.quality
      if (quality === null) {
        if (!catQuality.has(catId)) catQuality.set(catId, Titles.clean(cat.label).quality)
        quality = catQuality.get(catId) ?? null
      }
      if (use === null) {
        if (cat.adult) return
        rest.add({
          kind, id, name: clean.name, year: shownYear, language: Tags.language(tag) ?? cat.language ?? cat.spoken, tmdb,
          container: o.str('container_extension'), quality, poster: o.str('stream_icon') ?? o.str('cover'),
        })
        return
      }
      // "MULTI Landman" names no language of its own, even inside a Dutch category.
      const labelled = use.language !== null && tag !== Tags.MULTI
      const multi = tag === Tags.MULTI || (tag === null && cat.multi)
      const seriesDub = kind === KIND_SERIES && clean.dubbed
      const name = seriesDub ? `${clean.name} (NL gesproken)` : clean.name
      let key: string | null = null
      if (tmdb === null) {
        const k = known.get(`${prefix}|${Titles.fold(name)}|${shownYear ?? 0}`)
        if (k !== undefined && k !== '') key = k
      }
      if (key === null) {
        key = prefix + ':' + (tmdb !== null ? 't' + tmdb : 'n:' + Titles.fold(clean.name) + ':' + (year ?? 0)) + (seriesDub ? ':nl' : '')
      }
      let topRank = 0
      if ((cat.flags & Flags.TOP) !== 0) {
        const n = (topCounters.get(catId) ?? 0) + 1
        topCounters.set(catId, n)
        topRank = n + 1000 * use.lang
      }
      const rating0 = o.double('rating') ?? 0
      const plot = o.str('plot')
      const cand = new Candidate(
        key, kind, id, name, shownYear,
        o.str('stream_icon') ?? o.str('cover'),
        o.str('container_extension'),
        o.long('added') ?? o.long('last_modified') ?? 0,
        rating0 >= 0.1 && rating0 <= 9.4 ? rating0 : 0, // 9.5+ on this kind of line is a placeholder, not a score
        use.lang,
        maskOr(cat.genres, Genre.mask(o.str('genre'))),
        cat.services, cat.flags & ~Flags.TOP, topRank,
        (clean.dubbed && kind === KIND_MOVIE) || use.mark === Mark.DUB,
        quality,
        plot === null ? null : plot.slice(0, 700), o.firstString('backdrop_path'),
        labelled, use.language !== null && !content.own(use.language) ? use.language : content.home, use.mark, multi,
      )
      const existing = out.get(key)
      if (!existing) {
        out.set(key, cand)
        return
      }
      if (key.indexOf('m:t') === 0) {
        let parts = names.get(key)
        if (!parts && existing.name !== name) names.set(key, (parts = [existing.copied()]))
        const part = parts?.find((p) => p.name === name)
        if (part) this.merge(part, cand)
        else if (parts) parts.push(cand)
      }
      this.merge(existing, cand)
    }, undefined, new TimeSlicer(this.budget))
    if (kind === KIND_MOVIE) await this.partFilms(out, names)
    if (kind === KIND_MOVIE && profile.base !== null) {
      const marks = new Map<string, Set<Mark | null>>()
      out.forEach((c, key) => marks.set(key, new Set([c.mark, ...c.copies.map((it) => it.mark)])))
      for (const [first, second] of yearApart(marks)) {
        this.merge(out.get(first) as Candidate, out.get(second) as Candidate)
        out.delete(second)
      }
    }
    return given > 0 && cats.size > 0 ? Array.from(out.values()) : null
  }

  /** Takes the films listed under another film's number out of it ([WrongNumbers]), to a key by their own name. */
  private async partFilms(out: Map<string, Candidate>, names: ReadonlyMap<string, Candidate[]>): Promise<void> {
    const wrong = new WrongNumbers<Candidate>()
    const slice = new TimeSlicer(this.budget)
    // The screen gets its turn between reading the list and this, and between this and what follows.
    await slice.rest()
    const films = Array.from(out.values()).filter((c) => c.key.indexOf('m:t') === 0)
    const each = async (block: (c: Candidate, others: Candidate[]) => void): Promise<void> => {
      for (let i = 0; i < films.length; i++) {
        if (i % 256 === 0 && slice.due()) await slice.rest()
        const c = films[i] as Candidate
        const parts = names.get(c.key)
        if (parts) parts.forEach((p) => block(p, parts.filter((o) => o !== p)))
        else block(c, [])
      }
    }
    await each((c, others) => wrong.suspect(c, others))
    await slice.rest()
    if (!wrong.any) return
    await each((c) => wrong.see(c))
    const strays = wrong.found()
    for (const key of Array.from(new Set(strays.map((s) => s.key)))) {
      const rest = (names.get(key) ?? []).filter((c) => strays.indexOf(c) < 0)
      if (rest.length === 0) {
        out.delete(key)
        continue
      }
      const film = rest.reduce((a, b) => this.join(a, b))
      film.parted = true
      out.set(key, film)
    }
    for (const s of strays) {
      // "Avengers Endgame Encore 2026" is the same film as "Avengers: Endgame Encore (2026)".
      const end = s.year === null ? /^(.+?)\s+((?:19|20)\d{2})$/.exec(s.name) : null
      if (end) {
        s.name = end[1] as string
        s.year = Number(end[2])
      }
      s.key = `m:n:${Titles.fold(s.name)}:${s.year ?? 0}`
      const there = out.get(s.key)
      out.set(s.key, there ? this.join(there, s) : s)
    }
  }

  /** [merge] for two that may both have copies already. */
  private join(a: Candidate, b: Candidate): Candidate {
    this.merge(a, b)
    a.copies.push(...b.copies.slice(0, Math.max(0, 3 * MAX_COPIES - a.copies.length)))
    return a
  }

  /** Same title seen again (other category, other language, other quality): keep the best, merge signals. */
  private merge(a: Candidate, b: Candidate): void {
    // Every other listing stays: a film's as versions to choose, a series' as files to fall back on when an
    // episode of the preferred one arrives too slowly. Which is which is settled in [store].
    const alt = (c: Candidate): void => {
      if (a.copies.length < 3 * MAX_COPIES) a.copies.push(c.listing()) // a snapshot: [a] itself is overwritten below
    }
    if (b.score < a.score) {
      alt(a)
      a.sourceId = b.sourceId
      a.container = b.container
      a.name = b.name
      a.lang = b.lang
      a.dubbed = b.dubbed
      a.quality = b.quality
      a.labelled = b.labelled
      a.exact = b.exact
      a.mark = b.mark
      a.multi = b.multi
      a.poster = b.poster ?? a.poster
    } else {
      alt(b)
      if (a.poster === null) a.poster = b.poster
    }
    a.genres = maskOr(a.genres, b.genres)
    a.services = maskOr(a.services, b.services)
    a.flags = a.flags | b.flags
    a.addedTs = Math.max(a.addedTs, b.addedTs)
    a.rating = Math.max(a.rating, b.rating)
    if (b.topRank !== 0 && (a.topRank === 0 || b.topRank < a.topRank)) a.topRank = b.topRank
    if (a.plot === null) a.plot = b.plot
    if (a.backdrop === null) a.backdrop = b.backdrop
  }

  /**
   * Writes the titles that are new or changed since [stored] and adds every key to [seen]. [cleanParted]: films
   * another one was taken out of are written again without what was gathered for them. [onPart]: how much of it
   * is done, 0 to 1.
   * @return how many were written.
   */
  private async store(items: readonly Candidate[], gen: number, stored: ReadonlyMap<string, number>, seen: Set<string>, cleanParted: boolean, onPart: (part: number) => void): Promise<number> {
    const parted = new Set(items.filter((c) => c.parted).map((c) => c.key))
    const real = items.some((c) => c.kind !== KIND_MOVIE) ? realNames(await this.db.trends().startingWith('real:')) : new Map<string, ListedReal>()
    let written = 0
    let chunk: TitleCore[] = []
    const slice = new TimeSlicer(this.budget)
    const write = async (): Promise<void> => {
      const part = chunk
      chunk = []
      written += part.length
      // A title that now points at another entry of the provider (another language version, a
      // re-upload): its stored episode list belongs to the old entry and must not be used again.
      // A first catalog has nothing older to compare with.
      const first = stored.size === 0
      const moved = first ? [] : await this.db.catalog().movedTitles(part.map((it) => it.key), part.map((it) => `${it.key}|${it.sourceId}`))
      // One that goes by the name of another title now: nothing gathered under the old name is about it.
      const had = new Map(first ? [] : (await this.db.catalog().known(part.map((it) => it.key))).map((it) => [it.key, it.name] as const))
      const other = new Set<string>()
      for (const c of part) {
        const name = had.get(c.key)
        if (name !== undefined && ((cleanParted && parted.has(c.key)) || !Titles.sameTitle(c.name, [name]))) other.add(c.key)
      }
      await this.db.catalog().upsertTitles(first ? part : await this.keepProviderArt(part, other))
      if (moved.length > 0) {
        await this.db.catalog().deleteEpisodesOf(moved)
        await this.db.catalog().expireDetail(moved)
      }
      if (other.size > 0) await this.db.catalog().forgetDetail(Array.from(other))
      // It went by the other film's name until now, and TMDB's answer was refused for that.
      await this.db.catalog().askTmdbAgain(Array.from(other).concat(moved).filter((key) => parted.has(key)))
    }
    for (let i = 0; i < items.length; i++) {
      if (i % 256 === 0 && slice.due()) await slice.rest()
      const c = items[i] as Candidate
      const lines =
        c.kind === KIND_MOVIE ? filmAlts(c.listing(), c.copies, MAX_COPIES, maskHas(c.genres, FOR_CHILDREN)) : seriesAlts(c.listing(), c.copies, MAX_COPIES)
      const core0 = TitleCore({
        key: c.key, kind: c.kind, sourceId: c.sourceId, name: c.name, search: Titles.fold(c.name),
        year: c.year, poster: c.poster, container: c.container, addedTs: c.addedTs, rating: c.rating,
        lang: c.lang, pGenres: c.genres, services: c.services,
        flags: c.flags | (c.topRank > 0 ? Flags.TOP : 0), topRank: c.topRank,
        alts: lines.length > 0 ? lines.join('\n') : null,
        pPlot: c.plot, pBackdrop: c.backdrop, gen,
      })
      // Listed under another series' name, and its episodes told which one it is. The fingerprint stays the provider's own.
      const r = real.get(c.key)
      const own = r !== undefined && r.sourceId === c.sourceId
        ? { name: r.real.name, search: Titles.fold(r.real.name), year: r.real.year, pPlot: null, pGenres: maskAnd(c.genres, FOR_CHILDREN) } : {}
      const core = { ...core0, coreHash: fingerprint(core0), ...own }
      seen.add(core.key)
      if (stored.get(core.key) === core.coreHash && !(cleanParted && parted.has(core.key))) continue
      chunk.push(core)
      if (chunk.length === 400) {
        await write()
        onPart((i + 1) / items.length)
      }
    }
    if (chunk.length > 0) await write()
    return written
  }

  /**
   * The titles once found in a language the viewer does not follow ([OTHER_LANGUAGE]): as the provider has them
   * now. What it no longer has goes, like any other title. Not those that came in with the rest: they are [seen].
   */
  private async storeOthers(kind: number, gen: number, stored: ReadonlyMap<string, number>, seen: Set<string>): Promise<number> {
    const prefix = kind === KIND_MOVIE ? 'm:' : 's:'
    const had = (await this.db.catalog().withOtherLanguage()).filter((it) => it.key.startsWith(prefix) && !seen.has(it.key))
    const found = await this.db.others.of(kind, new Set(had.map((it) => it.key)), new Set(had.map((it) => `${it.search}|${it.year ?? 0}`)))
    const now = found.map((it) => it.core(gen))
    now.forEach((it) => seen.add(it.key))
    const changed = now.filter((it) => stored.get(it.key) !== it.coreHash)
    if (changed.length === 0) return 0
    const moved = await this.db.catalog().movedTitles(changed.map((it) => it.key), changed.map((it) => `${it.key}|${it.sourceId}`))
    await this.db.catalog().upsertTitles(await this.keepProviderArt(changed, new Set()))
    if (moved.length > 0) {
      await this.db.catalog().deleteEpisodesOf(moved)
      await this.db.catalog().expireDetail(moved)
    }
    return changed.length
  }

  /**
   * A list that leaves out a title's poster, picture or description does not blank what an earlier list
   * gave. Its fingerprint stays the provider's own, so an unchanged title is still not written again.
   * Not for [other]: what those had is another title's.
   */
  private async keepProviderArt(chunk: TitleCore[], other: ReadonlySet<string>): Promise<TitleCore[]> {
    const lacking = chunk.filter((it) => !other.has(it.key)).filter((it) => it.poster === null || isBlank(it.poster) || it.pBackdrop === null || it.pPlot === null).map((it) => it.key)
    if (lacking.length === 0) return chunk
    const had = new Map((await this.db.catalog().providerArt(lacking)).map((it) => [it.key, it] as const))
    return chunk.map((c) => {
      const h = had.get(c.key)
      if (!h) return c
      return {
        ...c,
        poster: c.poster !== null && !isBlank(c.poster) ? c.poster : h.poster,
        pBackdrop: c.pBackdrop ?? h.pBackdrop,
        pPlot: c.pPlot ?? h.pPlot,
      }
    })
  }

  /**
   * Titles about to be removed that came back under another key (same kind, name and year): typically a
   * new film the provider first listed without its TMDB number. Their pictures and descriptions move to the
   * new entry, so it does not show as a blank tile until TMDB is asked again.
   */
  private async carryOver(gone: readonly string[], added: readonly string[]): Promise<void> {
    if (added.length === 0) return
    const id = (it: { kind: number; search: string; year: number | null }): string => `${it.kind}|${it.search}|${it.year ?? 0}`
    const fresh = new Map<string, string>()
    for (let i = 0; i < added.length; i += 500) {
      ;(await this.db.catalog().known(added.slice(i, i + 500))).forEach((it) => fresh.set(id(it), it.key))
    }
    const old: Array<[string, TitleEntity]> = []
    for (let i = 0; i < gone.length; i += 500) {
      const back = (await this.db.catalog().known(gone.slice(i, i + 500))).filter((it) => fresh.has(id(it))).map((it) => it.key)
      ;(await this.db.catalog().titles(back)).forEach((it) => {
        const key = fresh.get(id(it))
        if (key !== undefined) old.push([key, it])
      })
    }
    if (old.length === 0) return
    for (const [key, it] of old) {
      await this.db.catalog().carryOver(
        key, it.poster, it.pBackdrop, it.pPlot, it.tPoster !== null && it.tPoster !== '' ? it.tPoster : null, it.tBackdrop, it.tGenres,
        it.dPlot, it.dBackdrop, it.lPlot, it.lPlotLocale,
      )
    }
  }

  private async syncChannels(
    src: Source, order: readonly string[], cats: ReadonlyMap<string, ChannelGroup>, gen: number, content: ContentPrefs, profile: ProviderProfile,
    onItem: (n: number) => void,
  ): Promise<LiveResult> {
    // By country, as the viewer ordered them, and by the provider's group.
    const byGroup = new Map<Country, Map<string, JsonObj[]>>()
    const counts = new Map<Country, number>()
    let read = 0
    const given = await this.client.forEach(src, 'get_live_streams', [], (o) => {
      onItem(++read)
      const catId = o.str('category_id')
      if (catId === null) return
      const group = cats.get(catId)
      if (!group) return
      const raw = o.str('name') ?? ''
      if (group.adult || group.radio || Titles.isDivider(raw)) return
      const country = Categories.countryOf(group, raw, content, profile)
      counts.set(country, (counts.get(country) ?? 0) + 1)
      const wanted = content.tvOf(country)
      if (wanted === null) return
      if (wanted.sportOnly && SPORT_KINDS.indexOf(ChannelKinds.of(Cameras.channelName(raw), [group.label], [])) < 0) return
      let groupsOf = byGroup.get(country)
      if (!groupsOf) byGroup.set(country, (groupsOf = new Map()))
      const list = groupsOf.get(catId)
      if (list) list.push(o)
      else groupsOf.set(catId, [o])
    }, undefined, new TimeSlicer(this.budget))
    // No channels at all, or no groups: as with the titles (keepStored), the stored ones stay.
    if (given === 0 || cats.size === 0) {
      const kept = (await this.db.channels().all()).length
      if (kept > 0) return { channels: kept, groups: (await this.db.channels().groups()).length, changed: false }
    }
    // What there is to choose from in Settings, the provider's own countries first.
    if (given > 0) await this.prefs.saveCountryCounts(counts)
    const channels: ChannelEntity[] = []
    const groups: ChannelGroupEntity[] = []
    const named = new Set<string>()
    let sort = 0
    const slice = new TimeSlicer(this.budget)
    for (const { country } of content.tv) for (const gid of order) {
      const list = byGroup.get(country)?.get(gid)
      if (!list) continue
      if (!named.has(gid)) {
        named.add(gid)
        groups.push({ id: gid, name: (cats.get(gid) as ChannelGroup).label, sort: groups.length })
      }
      for (let i = 0; i < list.length; i++) {
        if (i % 256 === 0 && slice.due()) await slice.rest()
        const o = list[i] as JsonObj
        const id = o.long('stream_id')
        if (id === null) continue
        const name = Cameras.channelName(o.str('name') ?? '')
        const archive = o.bool('tv_archive')
        const days = o.long('tv_archive_duration')
        channels.push(
          ChannelEntity({
            id, name, search: Titles.fold(name), logo: o.str('stream_icon'), groupId: gid,
            epgId: o.str('epg_channel_id'), num: i + 1, sort: sort++, archive, gen,
            family: ChannelCopies.family(content.prefix(country), name),
            archiveDays: archive ? Math.min(Math.max(days === null ? 0 : (days | 0), 0), 30) : 0,
          }),
        )
      }
    }
    // "ESPN" and "ESPN 1" with one guide: one channel.
    const one = ChannelCopies.numberOne(channels.map((it) => [it.family, it.epgId] as [string, string | null]))
    if (one.size > 0) for (let i = 0; i < channels.length; i++) {
      const c = channels[i] as ChannelEntity
      channels[i] = { ...c, family: one.get(c.family) ?? c.family }
    }
    // The same channels in the same groups and order as stored: nothing is written.
    const same =
      sameRows(await this.db.channels().groups(), groups) &&
      sameRows((await this.db.channels().all()).map((it) => ({ ...it, gen: 0 })), channels.map((it) => ({ ...it, gen: 0 })))
    if (same) return { channels: channels.length, groups: groups.length, changed: false }
    // (Kotlin: one transaction.)
    await this.db.channels().clearGroups()
    await this.db.channels().insertGroups(groups)
    for (let i = 0; i < channels.length; i += 500) await this.db.channels().insertChannels(channels.slice(i, i + 500))
    return { channels: channels.length, groups: groups.length, changed: true }
  }
}

// SyncWorker (the WorkManager job that updates the catalog while the app is closed) is not ported: a web app
// has no background job. The app updates the catalog on start and on a timer by the rule in [catalogUpdate]
// (Watching.ts); the lead wires that in App.ts.
