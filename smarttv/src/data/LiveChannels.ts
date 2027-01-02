/**
 * The channel list with each channel once (LiveChannels.kt).
 *
 * Differences from Kotlin: the constructor's `Context` is gone; it only served [screenTier], which asked the
 * window manager for the display's biggest mode. Here that is [display]: a function giving the longest side of
 * the screen in physical pixels (default: the page's screen size times its pixel ratio; a shell that knows
 * better, e.g. from `platform.device().uhd`, passes its own). `Dispatchers.Default` is just the body.
 */
import { CameraKind, CameraSet, Cameras } from '../core/Cameras'
import { ChannelCopies, CopyFact } from '../core/ChannelCopies'
import { ChannelKind, ChannelKinds } from '../core/ChannelKind'
import type { Country } from '../core/Country'
import { ContentPrefs } from '../core/Taxonomy'
import { compareBy, distinctBy, sortedBy, sortedByDescending, sortedWith, maxByOrNull } from '../kit/collections'
import { Mutex, orDefault } from '../kit/scope'
import { ifBlank, substringAfter, substringBefore } from '../kit/strings'
import { Texts, countryTitle } from '../ui/Texts'
import type { StringKey } from '../ui/Texts'
import type { AppDatabase } from './db/AppDatabase'
import type { ChannelEntity } from './db/Entities'
import type { ChannelSettingEntity, CopyFactEntity } from './db/LiveUser'
import type { UserDatabase } from './db/UserDatabase'
import type { Prefs } from './Prefs'

/**
 * A channel as the viewer sees it: once, with every copy the provider lists of it ("NPO 1 HD", "NPO 1 FHD
 * 50FPS", "NPO 1 4K") as its versions. [number] is its place in the full list: what the number keys dial.
 */
export class LiveChannel {
  constructor(
    readonly family: string,
    readonly name: string,
    readonly logo: string | null,
    /** In the provider's order; [LiveChannels.versions] gives the order to play them in. */
    readonly copies: ChannelEntity[],
    readonly number: number,
    readonly groups: string[],
  ) {}

  /** The copy that stands for the channel where one is needed (favourites, the guide). */
  get main(): ChannelEntity {
    return this.copies[0] as ChannelEntity
  }

  get archive(): boolean {
    return this.copies.some((it) => it.archive)
  }

  has(id: number): boolean {
    return this.copies.some((it) => it.id === id)
  }

  copy(change: Partial<{ family: string; name: string; logo: string | null; copies: ChannelEntity[]; number: number; groups: string[] }>): LiveChannel {
    const c = { family: this.family, name: this.name, logo: this.logo, copies: this.copies, number: this.number, groups: this.groups, ...change }
    return new LiveChannel(c.family, c.name, c.logo, c.copies, c.number, c.groups)
  }
}

/**
 * A group of the channel list: a country the viewer chose, or a topic across them ("Sport", "Kids"); never the
 * provider's lists, which are packages and qualities ("Nederland Ultra", "Basis TV+").
 */
export class LiveGroup {
  constructor(readonly id: string, readonly name: string, readonly channels: LiveChannel[]) {}
}

/** One version of a channel in the choice of versions: the copy and what to call it. */
export class ChannelVersion {
  constructor(
    readonly copy: ChannelEntity,
    readonly label: string,
    readonly tier: number,
    readonly mark: string = copy.name,
    readonly fact: CopyFact = new CopyFact(),
  ) {}

  /** What is spoken, as far as known. */
  get languages(): readonly string[] {
    return this.fact.languages
  }

  /** Known to be in another language than [v]. */
  foreignTo(v: ChannelVersion): boolean {
    return this.languages.length > 0 && v.languages.length > 0 && !this.languages.some((it) => v.languages.indexOf(it) >= 0)
  }

  /** The versions in another language than [now], the best of each language: the same programme with other commentary. */
  static otherLanguages(versions: readonly ChannelVersion[], now: ChannelVersion | null): ChannelVersion[] {
    const seen = new Set<string>(now?.languages ?? [])
    return versions.filter((v) => {
      if (v.copy.id === now?.copy.id || v.languages.length === 0 || v.languages.some((it) => seen.has(it))) return false
      v.languages.forEach((it) => seen.add(it))
      return true
    })
  }
}

/** What a channel mostly shows, in the order shown and numbered. Without a [label]: shown under its country. */
export class Category {
  static readonly entries: Category[] = []
  private constructor(readonly name: string, readonly ordinal: number, readonly label: StringKey | null) {
    Category.entries.push(this)
  }
  static readonly GENERAL = new Category('GENERAL', 0, null)
  static readonly SPORT = new Category('SPORT', 1, 'cat_sport')
  static readonly FILMS = new Category('FILMS', 2, 'cat_films')
  static readonly SERIES = new Category('SERIES', 3, 'cat_series')
  static readonly KIDS = new Category('KIDS', 4, 'cat_kids')
  static readonly DOCS = new Category('DOCS', 5, 'cat_docs')
  static readonly NEWS = new Category('NEWS', 6, 'cat_news')
  static readonly MUSIC = new Category('MUSIC', 7, 'cat_music')
  /** Channels of everything from the viewer's other countries. */
  static readonly ABROAD = new Category('ABROAD', 8, null)
  static readonly EVENTS = new Category('EVENTS', 9, 'cat_events')

  get id(): string {
    return 'k/' + this.name
  }

  static of(kind: ChannelKind, first: boolean): Category {
    switch (kind) {
      case ChannelKind.GENERAL: return first ? Category.GENERAL : Category.ABROAD
      case ChannelKind.SPORT: return Category.SPORT
      case ChannelKind.FILMS: return Category.FILMS
      case ChannelKind.SERIES: return Category.SERIES
      case ChannelKind.KIDS: return Category.KIDS
      case ChannelKind.DOCS: return Category.DOCS
      case ChannelKind.NEWS: return Category.NEWS
      case ChannelKind.MUSIC: return Category.MUSIC
      default: return Category.EVENTS
    }
  }
}

const INT_MAX = 2147483647

/** What the browser says the screen is: its longest side in real pixels (a 4K panel behind a 1080p page counts as 4K). */
function defaultDisplay(): number {
  if (typeof screen === 'undefined') return 1920
  const ratio = (typeof window !== 'undefined' && window.devicePixelRatio) || 1
  return Math.max(screen.width, screen.height) * ratio
}

/** The group of the viewer's first country, whichever that is, and what the others' start with ("k/c/IR"). */
export const FIRST_COUNTRY = 'k/GENERAL'
export const COUNTRY = 'k/c/'

/** The most broadcasts of one race to choose from. */
const FEEDS = 8

/** Channels by family; one saved when all English channels were counted as one country is still found ("2/cnn"). */
export class Families {
  private byKey: Map<string, LiveChannel[]> | null = null

  constructor(private readonly exact: Map<string, LiveChannel>, private readonly content: ContentPrefs) {}

  get(family: string): LiveChannel | undefined {
    const found = this.exact.get(family)
    if (found !== undefined) return found
    if (this.byKey === null) {
      const byKey = new Map<string, LiveChannel[]>()
      this.exact.forEach((ch) => {
        const key = substringAfter(ch.family, '/')
        const list = byKey.get(key)
        if (list) list.push(ch)
        else byKey.set(key, [ch])
      })
      this.byKey = byKey
    }
    return (this.byKey.get(substringAfter(family, '/')) ?? []).find((ch) => {
      const country = this.content.countryOf(ch.family)
      return country !== null && this.content.moved(substringBefore(family, '/'), country)
    })
  }
}

/** Kotlin's nested `LiveChannels.Snapshot`: a nested class has no type name in TypeScript, so it is a top-level `Snapshot`. */
export class Snapshot {
  readonly byFamily: Families
  /** The channels to go through: without the cameras of a race, which are chosen from the race itself. Search has them all. */
  readonly listed: LiveChannel[]
  private readonly byId = new Map<number, LiveChannel>()

  /** [main]: the ordinary channels (of everything, or of series) in number order. [content]: whose countries these are. */
  constructor(
    readonly all: LiveChannel[],
    readonly groups: LiveGroup[],
    readonly main: LiveChannel[] = [],
    content: ContentPrefs = new ContentPrefs(),
    /** The families of the cameras of a race: see [listed]. */
    cameras: ReadonlySet<string> = new Set<string>(),
  ) {
    this.listed = cameras.size === 0 ? all : all.filter((it) => !cameras.has(it.family))
    this.byFamily = new Families(new Map(all.map((it) => [it.family, it] as [string, LiveChannel])), content)
    all.forEach((ch) => ch.copies.forEach((it) => this.byId.set(it.id, ch)))
  }

  of(channelId: number): LiveChannel | null {
    return this.byId.get(channelId) ?? null
  }

  group(id: string): LiveGroup | null {
    return this.groups.find((it) => it.id === id) ?? null
  }

  private sets: Map<string, CameraSet<LiveChannel>> | null = null

  /** The provider groups that hold the cameras of a race, in channel order. Read once, when a race is watched. */
  get cameraSets(): Map<string, CameraSet<LiveChannel>> {
    if (this.sets !== null) return this.sets
    const byGroup = new Map<string, Array<[number, LiveChannel]>>()
    for (const ch of this.all) {
      const seen = new Set<string>()
      for (const it of ch.copies) {
        if (seen.has(it.groupId)) continue
        seen.add(it.groupId)
        const list = byGroup.get(it.groupId)
        if (list) list.push([it.sort, ch])
        else byGroup.set(it.groupId, [[it.sort, ch]])
      }
    }
    const sets = new Map<string, CameraSet<LiveChannel>>()
    byGroup.forEach((list, group) => {
      const set = Cameras.set(sortedBy(list, (it) => it[0]).map((it) => it[1]), (it) => it.name)
      if (set !== null) sets.set(group, set)
    })
    this.sets = sets
    return sets
  }
}

/**
 * The channel list with each channel once. Built from the catalog the first time it is asked for after a
 * catalog update, and kept in memory: a list of thousands of channels is merged in well under a second,
 * but not on every key press.
 */
export class LiveChannels {
  private readonly lock = new Mutex()
  private cached: Snapshot | null = null
  private settings = new Map<string, ChannelSettingEntity | null>()

  constructor(
    private readonly db: AppDatabase,
    private readonly user: UserDatabase,
    private readonly prefs: Prefs,
    private readonly display: () => number = defaultDisplay,
  ) {}

  /** The catalog changed: the next [snapshot] is built again. */
  invalidate(): void {
    this.cached = null
  }

  async snapshot(): Promise<Snapshot> {
    return this.cached ?? this.lock.withLock(async () => {
      if (this.cached) return this.cached
      const built = await this.build()
      this.cached = built
      return built
    })
  }

  /**
   * The cameras to choose from while [ch] is on: those of its own group first, with the drivers of another
   * when its own has none. [race]: the sport data says a race is on this channel, whatever it is called.
   * [broadcast]: the channel the cameras were opened from, while one of them is on. [showing]: the channels the
   * sport data finds the same race on, to choose from next to the group's own. [other]: another sport is on now
   * (darts on a channel named after Formula 1), so its name says nothing. Null without cameras.
   */
  async cameras(ch: LiveChannel, race: boolean = false, broadcast: LiveChannel | null = null, showing: LiveChannel[] = [], other: boolean = false): Promise<CameraSet<LiveChannel> | null> {
    const camera = Cameras.read(ch.name)
    if (other && !race && broadcast === null && (camera === null || camera.kind === CameraKind.MAIN)) return null
    if (camera === null && !race) return null
    const sets = (await this.snapshot()).cameraSets
    let own: CameraSet<LiveChannel> | null = null
    for (const it of ch.copies) if (own === null) own = sets.get(it.groupId) ?? null
    // "Data channel", or a name that ends in "Williams", means nothing outside such a group.
    if (own === null && !race && camera?.kind !== CameraKind.MAIN) return null
    const all = Array.from(sets.values())
    const riders = own !== null && own.drivers.length > 0 ? own : (all.find((it) => it.drivers.length > 0) ?? null)
    const set = own ?? riders ?? all[0] ?? null
    if (set === null) return null
    const main = broadcast ?? (camera === null || camera.kind === CameraKind.MAIN ? ch : (set.broadcast ?? riders?.broadcast ?? null))
    const others = showing.filter((it) => {
      const r = Cameras.read(it.name)
      return r === null || r.kind === CameraKind.MAIN
    })
    // In channel order, whichever of them is on: the one just chosen stays where it was in the list.
    const feeds = distinctBy((main !== null ? [main] : []).concat(set.feeds, riders?.feeds ?? [], others), (it) => it.family)
    return new CameraSet(main, set.extras, riders?.drivers ?? [], sortedBy(feeds.slice(0, FEEDS), (it) => it.number))
  }

  /** The broadcast [ch] is a camera of, also when it was not opened from there (search, an address). Null for any other channel. */
  async broadcastOf(ch: LiveChannel): Promise<LiveChannel | null> {
    const camera = Cameras.read(ch.name)
    if (camera === null || camera.kind === CameraKind.MAIN) return null
    const main = (await this.cameras(ch))?.broadcast ?? null
    return main !== null && main.family !== ch.family ? main : null
  }

  private async build(): Promise<Snapshot> {
    const dao = this.db.channels()
    const groupNames = new Map((await dao.groups()).map((it) => [it.id, it.name] as [string, string]))
    const channels = await dao.all()
    const families = new Map<string, ChannelEntity[]>()
    for (const ch of channels) {
      const f = this.familyOf(ch)
      const list = families.get(f)
      if (list) list.push(ch)
      else families.set(f, [ch])
    }
    // What every channel shows over the next day, from the guide: what kind of channel it is.
    const now = Date.now()
    const guide = new Map<number, number[]>()
    for (const it of await orDefault([], () => dao.genresBetween(now, now + 24 * 3600_000))) {
      const list = guide.get(it.channelId)
      if (list) list.push(it.genres)
      else guide.set(it.channelId, [it.genres])
    }
    let n = 0
    const kinds = new Map<string, ChannelKind>()
    const all: LiveChannel[] = []
    families.forEach((copies, family) => {
      // The name as the best-labelled copy writes it, without what only one copy says.
      const named = maxByOrNull(copies, (it) => ChannelCopies.quality(it.name).score) ?? (copies[0] as ChannelEntity)
      const name = ChannelCopies.base(named.name)
      const lists: string[] = []
      for (const it of copies) {
        const g = groupNames.get(it.groupId)
        if (g !== undefined && lists.indexOf(g) < 0) lists.push(g)
      }
      const genres = maxByOrNull(copies.map((it) => guide.get(it.id) ?? []), (it) => it.length) ?? []
      kinds.set(family, ChannelKinds.of(name, lists, genres))
      let logo: string | null = null
      for (const it of copies) {
        if (it.logo !== null && it.logo.trim() !== '') { logo = it.logo; break }
      }
      all.push(new LiveChannel(family, name, logo, copies, ++n, []))
    })
    const content = await orDefault(new ContentPrefs(), () => this.prefs.contentNow())
    const countryOf = new Map(all.map((it) => [it.family, content.countryOf(it.family) ?? content.country] as [string, Country]))
    const place = new Map(content.tv.map((it, i) => [it.country, i] as [Country, number]))
    // The cameras of a race are chosen from its broadcast, not zapped past one by one (a driver each, twenty
    // of them): out of the lists, and numbered after everything else so no other channel's number moves.
    // Only looked for in groups named after the sport, and left where they were when no broadcast leads there.
    const aside = new Set<string>()
    groupNames.forEach((groupName, id) => {
      if (!Cameras.isRace(groupName)) return
      const own = all.filter((ch) => ch.copies.some((it) => it.groupId === id))
      const set = Cameras.set(own, (it) => it.name)
      if (set === null || set.broadcast === null) return
      own.forEach((ch) => {
        const camera = Cameras.read(ch.name)
        if (camera !== null && camera.kind !== CameraKind.MAIN) aside.add(ch.family)
      })
    })
    const byCategory = new Map<Category, LiveChannel[]>()
    Category.entries.forEach((it) => byCategory.set(it, []))
    for (const ch of all) {
      if (aside.has(ch.family)) continue
      const country = countryOf.get(ch.family) as Country
      const own = kinds.get(ch.family) as ChannelKind
      const kind = own === ChannelKind.GENERAL && content.tvOf(country)?.sportOnly === true ? ChannelKind.SPORT : own
      ;(byCategory.get(Category.of(kind, country === content.country)) as LiveChannel[]).push(ch)
    }
    // Numbered as on Dutch television (1 NPO 1 ... 4 RTL 4 ... 9 Net5), then category by category, your first
    // country first: the number keys find the same channel whatever order the provider lists them in.
    const ordered: LiveChannel[] = []
    byCategory.forEach((list, cat) => {
      sortedWith(list, compareBy<LiveChannel>(
        (it) => (cat === Category.GENERAL ? (ChannelKinds.dutchNumber(it.name) ?? INT_MAX) : INT_MAX),
        (it) => place.get(countryOf.get(it.family) as Country) ?? content.tv.length,
      )).forEach((it) => ordered.push(it))
    })
    all.forEach((it) => { if (aside.has(it.family)) ordered.push(it) })
    const byNumber = new Map<string, LiveChannel>()
    ordered.forEach((ch, i) => byNumber.set(ch.family, ch.copy({ number: i + 1 })))
    const numbered = (list: LiveChannel[]): LiveChannel[] => sortedBy(list.map((it) => byNumber.get(it.family) as LiveChannel), (it) => it.number)
    const of = (cat: Category): LiveChannel[] => byCategory.get(cat) as LiveChannel[]
    const general = numbered(of(Category.GENERAL).concat(of(Category.ABROAD)))
    const ordinary = new Set(general.map((it) => it.family))
    // A row per country with everything it has, its ordinary channels first; then the topics, across countries.
    const groups: LiveGroup[] = []
    for (const { country, sportOnly } of content.tv) {
      if (sportOnly) continue
      const own = sortedBy(numbered(all.filter((it) => countryOf.get(it.family) === country && !aside.has(it.family))), (it) => (ordinary.has(it.family) ? 0 : 1))
      if (own.length > 0) groups.push(new LiveGroup(country === content.country ? FIRST_COUNTRY : COUNTRY + country.code, countryTitle(country), own))
    }
    byCategory.forEach((list, cat) => {
      if (cat.label !== null && list.length > 0) groups.push(new LiveGroup(cat.id, Texts.get(cat.label), numbered(list)))
    })
    const main = sortedBy(general.concat(numbered(of(Category.SERIES))), (it) => it.number)
    return new Snapshot(ordered.map((it) => byNumber.get(it.family) as LiveChannel), groups, main, content, aside)
  }

  /** What the catalog says, or for one from before families were kept, worked out from the name. */
  private familyOf(ch: ChannelEntity): string {
    return ifBlank(ch.family, () => ChannelCopies.family('0', ch.name))
  }

  /**
   * The best copy for this screen: on a 4K TV the "8K" one, which is in practice a 4K picture at a much
   * higher bitrate and looks sharper (a real 8K picture the box can't decode moves on to the next copy at
   * once); Full HD otherwise, where a 4K copy only costs bandwidth.
   */
  private tier: number | null = null
  get screenTier(): number {
    if (this.tier === null) {
      let mode = 1920
      try { mode = this.display() || 1920 } catch (_e) { /* the default */ }
      this.tier = mode >= 3000 ? 5 : mode >= 1600 ? 3 : 2
    }
    return this.tier
  }

  async setting(family: string): Promise<ChannelSettingEntity | null> {
    if (this.settings.has(family)) return this.settings.get(family) as ChannelSettingEntity | null
    const s = await this.user.live().setting(family)
    this.settings.set(family, s)
    return s
  }

  async saveSetting(family: string, change: (s: ChannelSettingEntity) => ChannelSettingEntity): Promise<void> {
    const now = (await this.setting(family)) ?? { family, aspect: 0, version: null, audio: null, subtitles: null, updatedAt: 0 }
    const next: ChannelSettingEntity = { ...change(now), updatedAt: Date.now() }
    await this.user.live().saveSetting(next)
    this.settings.set(family, next)
  }

  /** What is known of the copies, by family and mark. All of it at once: a line for each version ever played. */
  private facts: Map<string, CopyFactEntity> | null = null
  /** The viewer's own language, as read by the last [versions]. */
  private home: string | null = null

  private async known(): Promise<Map<string, CopyFactEntity>> {
    if (this.facts !== null) return this.facts
    const all = new Map<string, CopyFactEntity>()
    for (const f of await this.user.live().facts()) all.set(f.id, f)
    this.facts = all
    return all
  }

  private async saveFact(ch: LiveChannel, v: ChannelVersion, change: Partial<CopyFactEntity>): Promise<boolean> {
    const facts = await this.known()
    const id = ch.family + '|' + v.mark
    const now = facts.get(id) ?? { id, lines: 0, heard: '', spoken: null, updatedAt: 0 }
    const next = { ...now, ...change }
    if (next.lines === now.lines && next.heard === now.heard && next.spoken === now.spoken) return false
    next.updatedAt = Date.now()
    facts.set(id, next)
    await this.user.live().saveFact(next)
    return true
  }

  /** What [v] sends, seen while it plays: the height of its picture and the languages of its sound tracks. True when that is new. */
  learned(ch: LiveChannel, v: ChannelVersion, lines: number, heard: readonly string[]): Promise<boolean> {
    return this.saveFact(ch, v, { lines, heard: heard.join(',') })
  }

  /** The viewer says which language [v] speaks; null takes it back. */
  speaks(ch: LiveChannel, v: ChannelVersion, language: string | null): Promise<boolean> {
    return this.saveFact(ch, v, { spoken: language })
  }

  /** The viewer picked [v]: it plays first on this channel from now on. */
  choose(ch: LiveChannel, v: ChannelVersion): Promise<void> {
    return this.saveSetting(ch.family, (it) => ({ ...it, version: this.label(v.copy) + '\n' + v.mark }))
  }

  /** The languages to choose from for a version: the viewer's own, and English. */
  async spoken(): Promise<string[]> {
    return distinctBy(this.prefs.content.value.steps.map((it) => it.iso).concat('en'), (it) => it)
  }

  private all(ch: LiveChannel): ChannelVersion[] {
    const marks = ChannelCopies.marks(ch.copies.map((it) => it.name))
    return ch.copies.map((it, i) => {
      const mark = marks[i] as string
      const f = this.facts?.get(ch.family + '|' + mark)
      const fact = f ? new CopyFact(f.lines, f.heard.split(',').filter((l) => l !== ''), f.spoken) : new CopyFact()
      return new ChannelVersion(it, this.label(it, fact.tier), ChannelCopies.quality(it.name).tier, mark, fact)
    })
  }

  /**
   * The versions of a channel in the order to try them: the one chosen before (that very copy, or after
   * another provider one that is called the same), else the viewer's language and then the best this screen
   * shows, then the rest. When one fails the player moves on to the next.
   */
  async versions(ch: LiveChannel): Promise<ChannelVersion[]> {
    await this.known()
    this.home = this.prefs.content.value.home.spoken.iso
    // Put in order as the provider lists them (as [playsFirst] does), then named as they are offered.
    const named = new Map(this.offered(ch).map((it): [number, ChannelVersion] => [it.copy.id, it]))
    const ordered = ChannelCopies.order(this.all(ch), (it) => it.copy.name, this.screenTier, null, (it) => it.fact, this.home).map((it) => named.get(it.copy.id) ?? it)
    const chosen = (await this.setting(ch.family))?.version ?? null
    if (chosen === null) return ordered
    const [label, mark] = chosen.split('\n')
    const first = ordered.find((it) => it.mark === mark) ?? ordered.find((it) => this.label(it.copy) === label)
    return first === undefined ? ordered : [first].concat(ordered.filter((it) => it !== first))
  }

  /** The version that plays when nothing was chosen: the best this screen shows (what the channel list tags it with). */
  playsFirst(ch: LiveChannel): ChannelVersion {
    return ChannelCopies.order(this.all(ch), (it) => it.copy.name, this.screenTier, null, (it) => it.fact, this.home)[0] as ChannelVersion
  }

  /** The versions as they are offered to choose from: best first, each with a name of its own. */
  offered(ch: LiveChannel): ChannelVersion[] {
    const list = ChannelCopies.order(this.all(ch), (it) => it.copy.name, 5, null, (it) => it.fact)
    return ChannelCopies.apart(list.map((it) => it.label)).map((l, i) => {
      const v = list[i] as ChannelVersion
      return new ChannelVersion(v.copy, l, v.tier, v.mark, v.fact)
    })
  }

  label(copy: ChannelEntity, real: number = 0): string {
    return ChannelCopies.label(ChannelCopies.quality(copy.name), Texts.get('version_standard'), Texts.get('version_backup'), real)
  }
}
