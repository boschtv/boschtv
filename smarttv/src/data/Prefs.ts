/**
 * The settings of this TV (Prefs.kt). Android keeps them in a DataStore; here they are in localStorage, under
 * the same keys and with the same defaults, and the getters that return a Flow in Kotlin return a StateFlow
 * that is told when a setting it reads changed.
 *
 * Every key here belongs to the device, none to one profile (who is watching is itself a key, `profile`).
 * What belongs to a profile (history, My List, thumbs, favourite channels) is in UserDatabase.
 *
 * Differences from Kotlin: a property and a suspend function cannot have the same name in TypeScript, so
 * `suspend fun source()`, `content()`, `lastSync()` and `activeSubscription()` are [sourceNow], [contentNow],
 * [lastSyncNow] and [activeSubscriptionNow]; `markSynced` takes the catalog format (Kotlin reads the
 * top-level constant CATALOG_FORMAT of Sync.kt, which would make this file depend on it).
 */
import { BuildConfig } from '../BuildConfig'
import { ContentPrefs } from '../core/Taxonomy'
import { Country } from '../core/Country'
import { Language } from '../core/Language'
import { sortedByDescending } from '../kit/collections'
import { MutableStateFlow, type StateFlow } from '../kit/flow'
import { isBlank, toIntOrNull, toLongOrNull } from '../kit/strings'
import { Source } from './xtream/Xtream'
import { Subscription, Subscriptions } from './xtream/Subscriptions'

export interface AccountState {
  expiresAt: number | null
  maxConnections: number
  trial: boolean
  problem: string | null
}

/** What storage the settings use: localStorage on a TV, or anything with these methods in a test. */
export interface KeyValueStorage {
  getItem(key: string): string | null
  setItem(key: string, value: string): void
  removeItem(key: string): void
  readonly length: number
  key(index: number): string | null
}

const PREFIX = 'boschtv.'

/** The keys, as in Kotlin's `private object K`. A suffix says how the value is written: text, a number or yes/no. */
const K = {
  HOST: 'host',
  USER: 'user',
  PASS: 'pass',
  ENGLISH: 'english',
  BELGIAN: 'belgian',
  ENGLISH_LIVE: 'english_live',
  LAST_SYNC: 'last_sync',
  SYNCED_BY: 'synced_by',
  CATALOG_FORMAT: 'catalog_format',
  SYNC_UNFINISHED: 'sync_unfinished',
  TMDB_RULES_AT: 'tmdb_rules_5_at',
  LAST_TRENDS: 'last_trends',
  // Renamed when the guide gained subtitles, categories and pictures: an updated app reads it again at once.
  // v3: matches stored under their clubs (SportTitles): read once more after the update.
  LAST_GUIDE: 'last_guide_v3',
  // v2: matches stored under their clubs (SportTitles): a new name reads the free guide again once after the update.
  // v3: ESPN 1 found under the guide's "ESPN": read again once.
  // Now per country ("NL1:1798650000000,BE2:0"): one that did not come in is not taken for done with the others.
  FREE_GUIDES: 'free_guides',
  LAST_CHANNEL: 'last_channel',
  /** Matches with alerts on: "<ESPN id>@<until, ms>", one per line. */
  MATCH_ALERTS: 'match_alerts',
  /** What each of those is called, for the list of what is on: "<key>\t<name>", one per line. */
  ALERT_NAMES: 'alert_names',
  ALERT_CHOICES: 'alert_choices',
  /** The notifications of the last days (alerts, reminders), newest first; see Notices. */
  NOTICES: 'notices',
  NOTICES_SEEN: 'notices_seen',
  LAST_GROUP: 'last_group',
  // "live_ext" held "m3u8" for everyone before TS became the first choice: read under a new name, so that old value goes.
  LIVE_EXT: 'live_format',
  /** The channel last watched, by its name (ChannelEntity.family): kept with another provider too. */
  LAST_FAMILY: 'last_family',
  /** The app was last left on the Live TV page: it opens there again. */
  DEVICES_ASKED: 'devices_asked',
  START_LIVE: 'start_live',
  EXPIRES: 'expires',
  MAX_CONN: 'max_conn',
  TRIAL: 'trial',
  PROBLEM: 'problem',
  SYNC_REPORT: 'sync_report',
  /** The one language chosen before there was a list; kept as it was, see [ContentPrefs.legacyHome]. */
  HOME_LANGUAGE: 'home_language',
  /** The languages of films and series in order: "DUTCH,FLEMISH,ENGLISH". */
  LANGUAGES: 'languages',
  /** The countries of the TV channels in order: "NL,BE,UK:sport". */
  TV_COUNTRIES: 'tv_countries',
  /** How many channels this provider has per country: "IR=243,NL=203". */
  COUNTRY_COUNTS: 'country_counts',
  /** How many films and series this provider has per language: "PERSIAN=14200,ENGLISH=80". */
  LANGUAGE_COUNTS: 'language_counts',
  SERVER_ZONE: 'server_zone',
  PREVIEWS: 'previews',
  PREVIEW_SOUND: 'preview_sound',
  UPDATE_SNOOZE: 'update_snooze',
  SERVICE_LOGOS: 'service_logos',
  PROFILE: 'profile',
  SLEEP_CHECK: 'sleep_check',
  SPORT_FOLLOWS: 'sport_follows',
  /** The leagues switched on or off for the Stats page, per profile; see StatsLeagues. */
  STATS_LEAGUES: 'stats_leagues',
  /** The alphabet each profile last typed with: "3:PERSIAN,1:LATIN". */
  KEYBOARDS: 'keyboards',
  HIDE_SCORES: 'hide_scores',
  SUBS: 'subscriptions',
  ACTIVE_SUB: 'active_subscription',
} as const

function readKeyboards(stored: string): Map<number, string> {
  const out = new Map<number, string>()
  stored.split(',').forEach((e) => {
    const m = /^(\d+):(.*)$/.exec(e)
    if (m) out.set(Number(m[1]), m[2] as string)
  })
  return out
}

function readMarks(stored: string): Map<string, number> {
  const marks = new Map<string, number>()
  for (const part of stored.split(',')) {
    const [code, at] = part.split(':')
    if (code && Number(at) > 0) marks.set(code, Number(at))
  }
  return marks
}

/** Everything learned about one provider: forgotten when another subscription takes over. */
const LEARNED: string[] = [
  K.EXPIRES, K.MAX_CONN, K.TRIAL, K.PROBLEM, K.SERVER_ZONE, K.LIVE_EXT, K.LAST_SYNC, K.SYNCED_BY, K.CATALOG_FORMAT, K.SYNC_UNFINISHED,
  K.LAST_TRENDS, K.LAST_GUIDE, K.FREE_GUIDES, K.SYNC_REPORT, K.COUNTRY_COUNTS, K.LANGUAGE_COUNTS, K.LAST_CHANNEL, K.LAST_GROUP,
]

/** The settings as they are at one moment (DataStore's `Preferences`). It never changes: an edit makes a new one. */
export class Preferences {
  constructor(private readonly values: Readonly<Record<string, string>>) {}

  /** A copy of every value. */
  all(): Record<string, string> {
    return { ...this.values }
  }

  str(key: string): string | undefined {
    return Object.prototype.hasOwnProperty.call(this.values, key) ? this.values[key] : undefined
  }

  long(key: string): number | undefined {
    const v = this.str(key)
    if (v === undefined) return undefined
    const n = toLongOrNull(v)
    return n === null ? undefined : n
  }

  bool(key: string): boolean | undefined {
    const v = this.str(key)
    return v === undefined ? undefined : v === 'true'
  }
}

/** What a block passed to `edit` changes. */
export class MutablePreferences extends Preferences {
  readonly changed = new Map<string, string | null>()
  private current: Record<string, string>

  constructor(values: Readonly<Record<string, string>>) {
    super(values)
    this.current = { ...values }
  }

  override str(key: string): string | undefined {
    return Object.prototype.hasOwnProperty.call(this.current, key) ? this.current[key] : undefined
  }

  override long(key: string): number | undefined {
    const v = this.str(key)
    const n = v === undefined ? null : toLongOrNull(v)
    return n === null ? undefined : n
  }

  override bool(key: string): boolean | undefined {
    const v = this.str(key)
    return v === undefined ? undefined : v === 'true'
  }

  setStr(key: string, value: string): void {
    this.current[key] = value
    this.changed.set(key, value)
  }

  setLong(key: string, value: number): void {
    this.setStr(key, String(value))
  }

  setBool(key: string, value: boolean): void {
    this.setStr(key, value ? 'true' : 'false')
  }

  remove(key: string): void {
    delete this.current[key]
    this.changed.set(key, null)
  }

  snapshot(): Record<string, string> {
    return this.current
  }
}

/** A flow of [fn] of the settings that only tells when the answer is different (`map {…}.distinctUntilChanged()`). */
function derived<T>(source: StateFlow<Preferences>, fn: (p: Preferences) => T, same: (a: T, b: T) => boolean = Object.is): StateFlow<T> {
  let last: { from: Preferences; value: T } | null = null
  const read = (): T => {
    const from = source.value
    if (!last || last.from !== from) {
      const value = fn(from)
      last = { from, value: last && same(last.value, value) ? last.value : value }
    }
    return last.value
  }
  return {
    get value() {
      return read()
    },
    subscribe(listener) {
      let seen = read()
      return source.subscribe(() => {
        const next = read()
        if (!same(seen, next)) {
          seen = next
          listener(next)
        }
      })
    },
  }
}

/** "IR=243,NL=203", as [counted] writes it. */
function readCounts<T>(text: string, of: (code: string) => T | null): Map<T, number> {
  const out = new Map<T, number>()
  for (const part of text.split(',')) {
    const p = part.split('=')
    const it = p.length === 2 ? of(p[0] as string) : null
    const n = toIntOrNull(p[1] ?? null)
    if (it !== null && n !== null) out.set(it, n)
  }
  return out
}

function counted<T>(counts: Map<T, number>, code: (it: T) => string): string {
  return sortedByDescending(Array.from(counts.entries()), (it) => it[1]).map(([it, n]) => `${code(it)}=${n}`).join(',')
}

const sameCounts = <T,>(a: Map<T, number>, b: Map<T, number>) => a.size === b.size && Array.from(a.entries()).every(([c, n]) => b.get(c) === n)
const sameSource = (a: Source, b: Source) => a.equals(b)
const sameSubs = (a: Subscription[], b: Subscription[]) => Subscriptions.encode(a) === Subscriptions.encode(b)

export class Prefs {
  private readonly data: MutableStateFlow<Preferences>
  private readonly storage: KeyValueStorage

  /** Set when saving to the TV's storage failed (it is full or off): the settings then only last until the app closes. */
  saveProblem: unknown = null

  /** The profile that is watching; null before one was ever chosen. */
  readonly profile: StateFlow<number | null>
  readonly source: StateFlow<Source>
  /**
   * Every subscription saved on this TV; [source] is the one in use. An install from before there could
   * be more than one has just its login, which counts as subscription 0.
   */
  readonly subscriptions: StateFlow<Subscription[]>
  readonly activeSubscription: StateFlow<number>
  readonly content: StateFlow<ContentPrefs>
  /** How many channels the provider has per country, most first; empty before the first catalog update. */
  readonly countryCounts: StateFlow<Map<Country, number>>
  /** How many films and series the provider has per language, most first; empty before the first catalog update. */
  readonly languageCounts: StateFlow<Map<Language, number>>
  readonly lastSync: StateFlow<number>
  readonly account: StateFlow<AccountState>
  /** One-line summary of how well the last sync understood the provider's catalog. */
  readonly syncReport: StateFlow<string | null>
  /** The version whose update window was put off with "Later", while that lasts (24 hours). */
  readonly snoozedUpdate: StateFlow<string | null>
  /** Hover previews on the home screens: whether they play, and whether with sound. Both on by default. */
  readonly previews: StateFlow<[boolean, boolean]>
  /** "Are you still watching?" after a few episodes in a row without touching the remote. On by default. */
  readonly sleepCheck: StateFlow<boolean>
  /** Scores stay away until asked for, for watching a match later. Off by default. */
  readonly hideScores: StateFlow<boolean>
  /** The alphabet each profile last had on the search keyboard, by the profile's id. */
  readonly keyboards: StateFlow<Map<number, string>>

  /** [storage] defaults to localStorage, or to memory only where there is none. */
  constructor(
    storage?: KeyValueStorage,
    private readonly now: () => number = () => Date.now(),
  ) {
    this.storage = storage ?? defaultStorage()
    this.data = new MutableStateFlow(new Preferences(this.readAll()))
    const d = this.data
    this.profile = derived(d, (p) => p.long(K.PROFILE) ?? null)
    this.source = derived(d, (p) => new Source(p.str(K.HOST) ?? '', p.str(K.USER) ?? '', p.str(K.PASS) ?? ''), sameSource)
    this.subscriptions = derived(d, (p) => this.saved(p), sameSubs)
    this.activeSubscription = derived(d, (p) => (p.long(K.ACTIVE_SUB) ?? 0) | 0)
    this.content = derived(
      d,
      (p) =>
        ContentPrefs.legacy(Language.named(p.str(K.HOME_LANGUAGE) ?? null), p.bool(K.BELGIAN) ?? true, p.bool(K.ENGLISH) ?? true, p.bool(K.ENGLISH_LIVE) ?? false)
          .with(p.str(K.LANGUAGES) ?? null, p.str(K.TV_COUNTRIES) ?? null),
      (a, b) => a.equals(b),
    )
    this.countryCounts = derived(d, (p) => readCounts(p.str(K.COUNTRY_COUNTS) ?? '', (it) => Country.stored(it)), sameCounts)
    this.languageCounts = derived(d, (p) => readCounts(p.str(K.LANGUAGE_COUNTS) ?? '', (it) => Language.named(it)), sameCounts)
    this.lastSync = derived(d, (p) => p.long(K.LAST_SYNC) ?? 0)
    this.account = derived(
      d,
      (p) => ({ expiresAt: p.long(K.EXPIRES) ?? null, maxConnections: (p.long(K.MAX_CONN) ?? 1) | 0, trial: p.bool(K.TRIAL) ?? false, problem: p.str(K.PROBLEM) ?? null }),
      (a, b) => a.expiresAt === b.expiresAt && a.maxConnections === b.maxConnections && a.trial === b.trial && a.problem === b.problem,
    )
    this.syncReport = derived(d, (p) => p.str(K.SYNC_REPORT) ?? null)
    this.snoozedUpdate = derived(d, (p) => {
      const parts = p.str(K.UPDATE_SNOOZE)?.split('|')
      return parts && parts.length === 2 && (toLongOrNull(parts[1]) ?? 0) > this.now() ? parts[0] : null
    })
    this.previews = derived(d, (p) => [p.bool(K.PREVIEWS) ?? true, p.bool(K.PREVIEW_SOUND) ?? true] as [boolean, boolean], (a, b) => a[0] === b[0] && a[1] === b[1])
    this.sleepCheck = derived(d, (p) => p.bool(K.SLEEP_CHECK) ?? true)
    this.hideScores = derived(d, (p) => p.bool(K.HIDE_SCORES) ?? false)
    this.keyboards = derived(d, (p) => readKeyboards(p.str(K.KEYBOARDS) ?? ''))
  }

  private readAll(): Record<string, string> {
    const out: Record<string, string> = {}
    for (let i = 0; i < this.storage.length; i++) {
      const k = this.storage.key(i)
      if (k !== null && k.indexOf(PREFIX) === 0) {
        const v = this.storage.getItem(k)
        if (v !== null) out[k.slice(PREFIX.length)] = v
      }
    }
    return out
  }

  /** DataStore's `edit { }`: the block changes the settings; they are saved, and told to whoever listens, together. */
  private async edit<T = void>(block: (p: MutablePreferences) => T): Promise<T> {
    const p = new MutablePreferences(this.data.value.all())
    const result = block(p)
    p.changed.forEach((value, key) => {
      try {
        if (value === null) this.storage.removeItem(PREFIX + key)
        else this.storage.setItem(PREFIX + key, value)
      } catch (e) {
        // Storage is full or switched off: the setting stays in memory.
        this.saveProblem = e
      }
    })
    if (p.changed.size) this.data.value = new Preferences(p.snapshot())
    return result
  }

  private saved(p: Preferences): Subscription[] {
    const list = Subscriptions.decode(p.str(K.SUBS) ?? null)
    const current = new Source(p.str(K.HOST) ?? '', p.str(K.USER) ?? '', p.str(K.PASS) ?? '')
    return list.length === 0 && current.isConfigured ? [new Subscription((p.long(K.ACTIVE_SUB) ?? 0) | 0, current)] : list
  }

  async saveProfile(id: number): Promise<void> {
    await this.edit((p) => p.setLong(K.PROFILE, id))
  }

  async activeSubscriptionNow(): Promise<number> {
    return this.activeSubscription.value
  }

  /** Saves another subscription next to the ones there are (or a new password for one of them). Returns its id. */
  async addSubscription(s: Source): Promise<number> {
    let id = 0
    await this.edit((p) => {
      const [list, newId] = Subscriptions.with(this.saved(p), s)
      p.setStr(K.SUBS, Subscriptions.encode(list))
      id = newId
    })
    return id
  }

  /**
   * Makes subscription [id] the one in use. Its catalog is a database of its own, which the app opens
   * when it starts: the caller restarts the app afterwards.
   */
  async activate(id: number): Promise<void> {
    await this.edit((p) => {
      const list = this.saved(p)
      const sub = list.find((s) => s.id === id)
      if (!sub) return
      p.setStr(K.SUBS, Subscriptions.encode(list))
      p.setStr(K.HOST, sub.source.host)
      p.setStr(K.USER, sub.source.username)
      p.setStr(K.PASS, sub.source.password)
      p.setLong(K.ACTIVE_SUB, id)
      LEARNED.forEach((key) => p.remove(key))
    })
  }

  /** Forgets a subscription that is not the one in use. */
  async removeSubscription(id: number): Promise<void> {
    await this.edit((p) => {
      if (((p.long(K.ACTIVE_SUB) ?? 0) | 0) === id) return
      p.setStr(K.SUBS, Subscriptions.encode(this.saved(p).filter((s) => s.id !== id)))
    })
  }

  async saveSyncReport(text: string): Promise<void> {
    await this.edit((p) => p.setStr(K.SYNC_REPORT, text))
  }

  async serviceLogos(): Promise<string | null> {
    return this.data.value.str(K.SERVICE_LOGOS) ?? null
  }

  async saveServiceLogos(text: string): Promise<void> {
    await this.edit((p) => p.setStr(K.SERVICE_LOGOS, text))
  }

  async snoozeUpdate(version: string): Promise<void> {
    await this.edit((p) => p.setStr(K.UPDATE_SNOOZE, `${version}|${this.now() + 24 * 3600_000}`))
  }

  async setPreviews(on: boolean, sound: boolean): Promise<void> {
    await this.edit((p) => {
      p.setBool(K.PREVIEWS, on)
      p.setBool(K.PREVIEW_SOUND, sound)
    })
  }

  async setSleepCheck(on: boolean): Promise<void> {
    await this.edit((p) => p.setBool(K.SLEEP_CHECK, on))
  }

  async setKeyboard(profile: number, name: string): Promise<void> {
    await this.edit((p) => {
      const all = readKeyboards(p.str(K.KEYBOARDS) ?? '').set(profile, name)
      p.setStr(K.KEYBOARDS, Array.from(all).map(([id, n]) => id + ':' + n).join(','))
    })
  }

  async setHideScores(on: boolean): Promise<void> {
    await this.edit((p) => p.setBool(K.HIDE_SCORES, on))
  }

  async sportFollows(): Promise<string> {
    return this.data.value.str(K.SPORT_FOLLOWS) ?? ''
  }

  async saveSportFollows(v: string): Promise<void> {
    await this.edit((p) => p.setStr(K.SPORT_FOLLOWS, v))
  }

  async statsLeagues(): Promise<string> {
    return this.data.value.str(K.STATS_LEAGUES) ?? ''
  }

  async saveStatsLeagues(v: string): Promise<void> {
    await this.edit((p) => p.setStr(K.STATS_LEAGUES, v))
  }

  /** The provider server's time zone for catch-up addresses; null when the provider does not say. */
  async serverZone(): Promise<string | null> {
    return this.data.value.str(K.SERVER_ZONE) ?? null
  }

  async sourceNow(): Promise<Source> {
    return this.source.value
  }

  async contentNow(): Promise<ContentPrefs> {
    return this.content.value
  }

  async lastSyncNow(): Promise<number> {
    return this.lastSync.value
  }

  /**
   * How the stored catalog was read ([K.CATALOG_FORMAT]). Catalogs from before the number existed count
   * as format 1 when 2.8.0 (versionCode 28) or later made them: that is how 2.8.0 reads names.
   */
  async catalogFormat(): Promise<number> {
    const p = this.data.value
    return p.long(K.CATALOG_FORMAT) ?? ((p.long(K.SYNCED_BY) ?? 0) >= 28 ? 1 : 0)
  }

  /** A catalog update started and did not get to the end (cut off, app closed): it is done again. */
  async syncUnfinished(): Promise<boolean> {
    return this.data.value.bool(K.SYNC_UNFINISHED) ?? false
  }

  async markSyncStarted(): Promise<void> {
    await this.edit((p) => p.setBool(K.SYNC_UNFINISHED, true))
  }

  /**
   * Since when TMDB answers are stored the current way (backdrops without text): a title looked up before
   * that is asked again when it is shown (now: TMDB's title must match the provider's name). Set the first time this version runs.
   */
  async tmdbRulesAt(): Promise<number> {
    const have = this.data.value.long(K.TMDB_RULES_AT)
    if (have !== undefined) return have
    const now = this.now()
    await this.edit((p) => {
      if (p.long(K.TMDB_RULES_AT) === undefined) p.setLong(K.TMDB_RULES_AT, now)
    })
    return this.data.value.long(K.TMDB_RULES_AT) ?? now
  }

  /** First login on this TV, before its language is asked: the TV's own language is the one chosen to start with. */
  async startFromDeviceLanguage(): Promise<void> {
    await this.edit((p) => this.startNew(p))
  }

  private startNew(p: MutablePreferences): void {
    if (p.str(K.HOME_LANGUAGE) !== undefined || p.str(K.LANGUAGES) !== undefined || !isEmpty(p.str(K.HOST))) return
    this.write(p, ContentPrefs.start(Language.ofDevice(), Country.ofDevice()))
    p.setStr(K.HOME_LANGUAGE, Language.ofDevice().name)
  }

  private write(p: MutablePreferences, c: ContentPrefs): void {
    p.setStr(K.LANGUAGES, c.storedLanguages)
    p.setStr(K.TV_COUNTRIES, c.storedTv)
  }

  async saveSource(s: Source): Promise<void> {
    await this.edit((p) => {
      // First login on this TV: start from the TV's own language (changeable in Settings).
      // Installs from before this setting existed have no value and stay Dutch.
      this.startNew(p)
      // The first login, or logging in again after logging out: it takes the catalog that is open now.
      const id = (p.long(K.ACTIVE_SUB) ?? 0) | 0
      p.setStr(K.SUBS, Subscriptions.encode([...this.saved(p).filter((sub) => sub.id !== id), new Subscription(id, s)]))
      p.setStr(K.HOST, s.host)
      p.setStr(K.USER, s.username)
      p.setStr(K.PASS, s.password)
    })
  }

  async saveAccount(a: { active: boolean; message: string; expiresAt: number | null; maxConnections: number; trial: boolean; formats: string[]; timezone: string | null }): Promise<void> {
    await this.edit((p) => {
      if (a.expiresAt !== null) p.setLong(K.EXPIRES, a.expiresAt)
      else p.remove(K.EXPIRES)
      p.setLong(K.MAX_CONN, a.maxConnections)
      p.setBool(K.TRIAL, a.trial)
      // The provider's own stream (MPEG-TS) when the account allows it: it is the channel as broadcast, with
      // nothing in between. HLS cuts it into pieces first, which adds delay and, on many servers, hiccups.
      p.setStr(K.LIVE_EXT, a.formats.indexOf('ts') >= 0 || a.formats.length === 0 ? 'ts' : 'm3u8')
      if (a.active) p.remove(K.PROBLEM)
      else p.setStr(K.PROBLEM, a.message)
      if (a.timezone !== null) p.setStr(K.SERVER_ZONE, a.timezone)
      else p.remove(K.SERVER_ZONE)
    })
  }

  async setProblem(message: string | null): Promise<void> {
    await this.edit((p) => {
      if (message === null) p.remove(K.PROBLEM)
      else p.setStr(K.PROBLEM, message)
    })
  }

  async saveContent(c: ContentPrefs): Promise<void> {
    await this.edit((p) => this.write(p, c))
  }

  async saveCountryCounts(counts: Map<Country, number>): Promise<void> {
    await this.edit((p) => p.setStr(K.COUNTRY_COUNTS, counted(counts, (it) => it.code)))
  }

  async saveLanguageCounts(counts: Map<Language, number>): Promise<void> {
    await this.edit((p) => p.setStr(K.LANGUAGE_COUNTS, counted(counts, (it) => it.name)))
  }

  async lastTrends(): Promise<number> {
    return this.data.value.long(K.LAST_TRENDS) ?? 0
  }

  async markTrends(): Promise<void> {
    await this.edit((p) => p.setLong(K.LAST_TRENDS, this.now()))
  }

  async matchAlerts(): Promise<string> {
    return this.data.value.str(K.MATCH_ALERTS) ?? ''
  }

  async saveMatchAlerts(v: string): Promise<void> {
    await this.edit((p) => p.setStr(K.MATCH_ALERTS, v))
  }

  async alertNames(): Promise<string> {
    return this.data.value.str(K.ALERT_NAMES) ?? ''
  }

  async saveAlertNames(v: string): Promise<void> {
    await this.edit((p) => p.setStr(K.ALERT_NAMES, v))
  }

  /** What you want to be told for each alert and how (AlertChoice), one a line. */
  async alertChoices(): Promise<string> {
    return this.data.value.str(K.ALERT_CHOICES) ?? ''
  }

  async saveAlertChoices(v: string): Promise<void> {
    await this.edit((p) => p.setStr(K.ALERT_CHOICES, v))
  }

  async notices(): Promise<string> {
    return this.data.value.str(K.NOTICES) ?? ''
  }

  async noticesSeen(): Promise<number> {
    return this.data.value.long(K.NOTICES_SEEN) ?? 0
  }

  async saveNotices(v: string, seen: number): Promise<void> {
    await this.edit((p) => {
      p.setStr(K.NOTICES, v)
      p.setLong(K.NOTICES_SEEN, seen)
    })
  }

  async lastGuide(): Promise<number> {
    return this.data.value.long(K.LAST_GUIDE) ?? 0
  }

  async markGuide(at: number = this.now()): Promise<void> {
    await this.edit((p) => p.setLong(K.LAST_GUIDE, at))
  }

  /** The guide download was cut off because something started playing: it is due again. */
  async unmarkGuide(): Promise<void> {
    await this.edit((p) => p.remove(K.LAST_GUIDE))
  }

  /** When each country's free guide was last read, by its code. */
  async freeGuides(): Promise<Map<string, number>> {
    return readMarks(this.data.value.str(K.FREE_GUIDES) ?? '')
  }

  async markFreeGuide(code: string, at: number = this.now()): Promise<void> {
    await this.edit((p) => {
      const marks = readMarks(p.str(K.FREE_GUIDES) ?? '')
      marks.set(code, at)
      p.setStr(K.FREE_GUIDES, Array.from(marks).map(([c, t]) => `${c}:${t}`).join(','))
    })
  }

  async markSynced(catalogFormat: number): Promise<void> {
    await this.edit((p) => {
      p.setLong(K.LAST_SYNC, this.now())
      p.setLong(K.SYNCED_BY, BuildConfig.VERSION_CODE)
      p.setLong(K.CATALOG_FORMAT, catalogFormat)
      p.setBool(K.SYNC_UNFINISHED, false)
    })
  }

  async liveExt(): Promise<string> {
    return this.data.value.str(K.LIVE_EXT) ?? 'ts'
  }

  async lastChannel(): Promise<[number | null, string | null]> {
    const p = this.data.value
    return [p.long(K.LAST_CHANNEL) ?? null, p.str(K.LAST_GROUP) ?? null]
  }

  async saveLastChannel(id: number, group: string): Promise<void> {
    await this.edit((p) => {
      p.setLong(K.LAST_CHANNEL, id)
      p.setStr(K.LAST_GROUP, group)
    })
  }

  async lastFamily(): Promise<string | null> {
    return this.data.value.str(K.LAST_FAMILY) ?? null
  }

  async saveLastFamily(family: string, group: string): Promise<void> {
    await this.edit((p) => {
      p.setStr(K.LAST_FAMILY, family)
      p.setStr(K.LAST_GROUP, group)
    })
  }

  /** Whether to share profiles with other devices was asked, or turned on: it is not asked by itself again. */
  async devicesAsked(): Promise<boolean> {
    return this.data.value.bool(K.DEVICES_ASKED) ?? false
  }

  async saveDevicesAsked(): Promise<void> {
    await this.edit((p) => p.setBool(K.DEVICES_ASKED, true))
  }

  /** Whether the app opens on the Live TV page: where it was when it was last left. */
  async startOnLive(): Promise<boolean> {
    return this.data.value.bool(K.START_LIVE) ?? false
  }

  async saveStartOnLive(live: boolean): Promise<void> {
    await this.edit((p) => p.setBool(K.START_LIVE, live))
  }

  /**
   * Forgets the IPTV subscription and everything that was learned about that provider. What belongs to
   * the people on this TV stays: language and preview choices, and who is watching. Returns the id of the
   * subscription that takes over when another one is saved, null when this was the only one.
   */
  async logout(): Promise<number | null> {
    let next: number | null = null
    await this.edit((p) => {
      // An install from before the language setting existed is Dutch without saying so. Write that down,
      // or the next login would take it for a new install and switch to the TV's own language.
      if (p.str(K.HOME_LANGUAGE) === undefined && !isEmpty(p.str(K.HOST))) p.setStr(K.HOME_LANGUAGE, Language.DUTCH.name)
      const id = (p.long(K.ACTIVE_SUB) ?? 0) | 0
      const rest = this.saved(p).filter((s) => s.id !== id)
      p.setStr(K.SUBS, Subscriptions.encode(rest))
      ;[K.HOST, K.USER, K.PASS, ...LEARNED].forEach((key) => p.remove(key))
      // Another subscription is saved: that one takes over (the caller restarts the app onto its catalog).
      if (rest.length) {
        const sub = rest[0]
        p.setStr(K.HOST, sub.source.host)
        p.setStr(K.USER, sub.source.username)
        p.setStr(K.PASS, sub.source.password)
        p.setLong(K.ACTIVE_SUB, sub.id)
        next = sub.id
      }
    })
    return next
  }
}

const isEmpty = (s: string | undefined) => s === undefined || s === ''

/** localStorage when there is one that works; else a memory-only stand-in (a private window, a TV that blocks it). */
export function defaultStorage(): KeyValueStorage {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(PREFIX + '__probe', '1')
      localStorage.removeItem(PREFIX + '__probe')
      return localStorage
    }
  } catch (_e) {
    // Falls through to memory.
  }
  return new MemoryStorage()
}

/** The keys in [s] that start with [prefix]. Reads the whole storage. */
export function keysWith(s: KeyValueStorage, prefix: string): string[] {
  const out: string[] = []
  for (let i = 0; i < s.length; i++) {
    const k = s.key(i)
    if (k !== null && k.indexOf(prefix) === 0) out.push(k)
  }
  return out
}

/** A storage that lives in memory: for tests, and where localStorage is not usable. */
export class MemoryStorage implements KeyValueStorage {
  private map = new Map<string, string>()

  get length(): number {
    return this.map.size
  }

  key(index: number): string | null {
    return Array.from(this.map.keys())[index] ?? null
  }

  getItem(key: string): string | null {
    return this.map.has(key) ? (this.map.get(key) as string) : null
  }

  setItem(key: string, value: string): void {
    this.map.set(key, value)
  }

  removeItem(key: string): void {
    this.map.delete(key)
  }
}

/** The tiles of plain poster rows: posters, posters with the selected one wide, or all wide. */
export type Tiles = 'POSTERS' | 'WIDE_SELECTED' | 'ALL_WIDE'

/**
 * How the rows look. Fixed: the app decides its own look, and these defaults are it (the glow and the
 * other tile layouts were try-outs; what a TV saved for them back then is ignored). [glow]: light around the selected tile. [tiles]: see [Tiles].
 * [wideSize]: 0 small, 1 medium, 2 large, for rows of all-wide tiles.
 */
export class Look {
  constructor(
    readonly glow: boolean = false,
    readonly tiles: Tiles = 'WIDE_SELECTED',
    readonly wideSize: number = 1,
  ) {}

  get wideFocus(): boolean {
    return this.tiles === 'WIDE_SELECTED'
  }

  get allWide(): boolean {
    return this.tiles === 'ALL_WIDE'
  }
}
