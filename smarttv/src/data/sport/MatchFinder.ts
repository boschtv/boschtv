import { Country } from '../../core/Country'
import { BE, BS, Regex, trim } from '../../core/Kt'
import { distinct, distinctBy, groupBy, sortedBy } from '../../kit/collections'
import { substringBefore } from '../../kit/strings'
import { F1Session, SessionKind, Sport, SportEvent, SportKind, Team } from './Model'
import { FightNight } from './FightNight'
import { Names } from './Names'
import { SportTile } from './SportTile'
import type { Tournament } from './Tournament'

/**
 * One programme of the TV guide. [channelKey] identifies a merged channel (its HD / 4K copies are one);
 * [country] is the code of the channel's group ("NL", "BE", "UK"), null when the group doesn't say.
 */
export class GuideItem {
  constructor(
    readonly channelKey: string,
    readonly channelName: string,
    readonly country: string | null,
    readonly start: number,
    readonly stop: number,
    readonly title: string,
    readonly subtitle: string | null,
    readonly description: string | null,
    readonly category: string | null,
    /** Not from the guide but from the name of a pay-per-view channel ([EventChannels]). */
    readonly eventChannel: boolean = false,
  ) {}

  /** `copy(subtitle = ...)` */
  copy(c: { subtitle?: string | null }): GuideItem {
    return new GuideItem(
      this.channelKey, this.channelName, this.country, this.start, this.stop, this.title,
      c.subtitle !== undefined ? c.subtitle : this.subtitle, this.description, this.category, this.eventChannel,
    )
  }
}

/** A channel that shows the event: one of the "versions" of its tile. [language] is a code like "nl", "nl-BE", "en". */
export class EventVersion {
  constructor(
    readonly channelKey: string,
    readonly channelName: string,
    readonly country: string | null,
    readonly language: string | null,
    readonly start: number,
    readonly stop: number,
    /** Only the league is named: the match may be on this channel, or on another of the round's. */
    readonly guess: boolean = false,
    /** A show that switches between all the matches of the round. */
    readonly switching: boolean = false,
  ) {}
}

const MIN = 60_000

/** Shows about matches rather than the match: looked for inside words ("ZDFsportstudio", "Radiocronaca"). */
const notTheMatchStems = [
  'highlight', 'hoogtepunt', 'samenvatting', 'studio', 'radio', 'magazin', 'zusammenfassung', 'resumen', 'sintesi',
  'terugblik', 'voorbeschouwing', 'nabeschouwing', 'praat', 'analys', 'talkshow', 'wiederholung', 'herhaling',
]

/** The same, as whole words or phrases. */
const notTheMatchWords = [
  'matchday', 'goals show', 'goal show', 'preview', 'review', 'recap', 'replay', 'reprise', 'konferenz', 'multi',
  'melhores momentos', 'compacto', 'best of', 'classic', 'classics', 'legends', 'documentary', 'doc', 'docu',
  'academy', 'f2', 'f3', 'formula 2', 'formula 3', 'formule 2', 'formule 3', 'formula e', 'formel e', 'formule e',
  'faster food', 'slipstream', 'confidential', 'esports', 'virtual', 'kids',
]

const notTheMatchCategories = ['talk', 'documentair', 'documentar', 'nieuws', 'news']

const f1Words = ['f1', 'formule 1', 'formula 1', 'formel 1', 'formula one', 'formula uno', 'grand prix', 'gp', 'gran premio', 'grande premio']
const raceWords = ['race', 'rennen', 'gara', 'carrera', 'course', 'corrida']
const qualiWords = ['qualifying', 'kwalificatie', 'qualifikation', 'qualifiche', 'qualifica', 'qualificacao', 'clasificacion', 'qualifications', 'quali', 'shootout']
const practiceWords = ['practice', 'training', 'trainingen', 'libres', 'libere', 'entrenamientos', 'fp1', 'fp2', 'fp3']
const practiceNumber = new Regex(`${BS}(?:fp|practice|training|libres|libere)\\s?([1-3])${BE}`)

const switchWords = ['schakelen', 'konferenz', 'goal rush', 'multiplex']

/** A guide item with its title and subtitle folded once ("Bodø/Glimt" -> "bodo glimt"). */
class Programme {
  readonly text: string
  readonly words: Set<string>
  private about: boolean | null = null
  private sport: SportKind | null | undefined = undefined

  constructor(readonly item: GuideItem) {
    this.text = ' ' + Names.fold([item.title, item.subtitle].filter((s): s is string => s !== null).join(' ')) + ' '
    this.words = new Set(this.text.split(' ').filter((w) => w.length > 0))
  }

  has(phrase: string): boolean {
    return this.text.indexOf(' ' + phrase + ' ') >= 0
  }

  /** Which sport it says it is, if it does. */
  get kind(): SportKind | null {
    if (this.sport === undefined) this.sport = SportTile.kindOf(this.item.category === null ? [] : [this.item.category], this.item.title, this.item.subtitle)
    return this.sport
  }

  get aboutTheMatch(): boolean {
    if (this.about === null) {
      const category = Names.fold(this.item.category ?? '')
      this.about = !notTheMatchStems.some((it) => this.text.indexOf(it) >= 0) &&
        !notTheMatchWords.some((it) => this.has(it)) &&
        !notTheMatchCategories.some((it) => category.indexOf(it) >= 0)
    }
    return this.about
  }
}

const minutesOf = (item: GuideItem): number => Math.floor((item.stop - item.start) / MIN)

function version(item: GuideItem, guess: boolean = false, switching: boolean = false): EventVersion {
  return new EventVersion(item.channelKey, item.channelName, item.country, MatchFinder.languageOf(item.country, item.channelName), item.start, item.stop, guess, switching)
}

/** On at the start: begins at most half an hour before or twenty minutes after it, or is already running. */
function onTime(e: SportEvent, item: GuideItem): boolean {
  return (item.start >= e.start - 30 * MIN && item.start <= e.start + 20 * MIN) || (item.start <= e.start && item.stop > e.start)
}

/** The viewer's own language first, then a regional form of it (Flemish for Dutch), then their next ones ([then]), English and the rest. */
function order(lang: string | null, viewer: string, then: readonly string[]): number {
  const next = distinct([...then, 'en'])
  if (lang === null) return next.length + 3
  const l = lang.toLowerCase()
  const v = viewer.toLowerCase()
  if (l === v) return 0
  if (substringBefore(l, '-') === substringBefore(v, '-')) return 1
  const at = next.indexOf(substringBefore(l, '-'))
  return 2 + (at < 0 ? next.length : at)
}

/** Other darts than the World Championship: the only one there is a schedule of ([DartsParser]). */
const otherDarts = ['premier league', 'matchplay', 'grand slam', 'players championship', 'uk open', 'european championship', 'world cup',
  'masters', 'wdf', 'lakeside', 'world series', 'grand prix', 'seniors', 'youth', 'modus']

/**
 * Whether the programme shows (a part of) this session: on for a good part of it, the same sport, and not
 * naming another tournament. A session is hours long, so a channel may join halfway.
 */
function isTournament(e: SportEvent, t: Tournament, p: Programme, alone: boolean): boolean {
  if (Math.min(p.item.stop, e.end) - Math.max(p.item.start, e.start) < 30 * MIN || p.item.start < e.start - 90 * MIN) return false
  if (t.kind === SportKind.DARTS) return p.kind === SportKind.DARTS && !otherDarts.some((it) => p.has(it))
  if (t.kind === SportKind.TENNIS) {
    const first = t.words[0]!
    return (p.kind === SportKind.TENNIS && (alone || t.words.some((it) => p.has(it)))) || (first.indexOf(' ') >= 0 && p.has(first))
  }
  if (t.kind === SportKind.FIGHTING) return FightNight.shows(t, p.item.title + ' ' + (p.item.subtitle ?? ''))
  return false
}

function matchesProgramme(e: SportEvent, p: Programme, alone: boolean = true): boolean {
  const item = p.item
  const minutes = minutesOf(item)
  const t = e.tournament
  if (t !== null) return minutes >= 40 && p.aboutTheMatch && isTournament(e, t, p, alone)
  if (!onTime(e, item)) return false
  if (e.sport === Sport.F1) {
    if (e.f1 === null) return false
    return minutes >= 30 && p.aboutTheMatch && isSession(e.f1, p)
  }
  const home = e.home
  const away = e.away
  if (home === null || away === null) return false
  // A match takes two hours on air; anything much shorter is a news item or a summary.
  // Leagues share names ("Rangers", "Panthers"), so for the other sports the whole name has to be there,
  // and a programme that says it is another sport is not it.
  const strict = e.sport === Sport.OTHER
  return minutes >= 40 && p.aboutTheMatch && (!strict || SportTile.fits(p.kind, e)) && named(home, p, strict) && named(away, p, strict)
}

function containsAll(words: Set<string>, parts: string[]): boolean {
  return parts.every((w) => words.has(w))
}

/**
 * Whether the programme names [team]: one of its names with all its words (club words like FC left out,
 * so "Arsenal FC" is Arsenal), or a word only that club has ("Dortmund" for Borussia Dortmund).
 */
function named(team: Team, p: Programme, strict: boolean = false): boolean {
  const names = team.aliases.map((a) => Names.fold(a).split(' ').filter((it) => it.length > 0 && !Names.clubWords.has(it)))
  if (names.some((it) => it.length > 0 && containsAll(p.words, it))) return true
  if (strict) return false
  return [team.name, team.shortName].map((it) => Names.fold(it).split(' ')).reduce((a, b) => a.concat(b), [] as string[])
    .some((it) => it.length >= 4 && !Names.clubWords.has(it) && !Names.commonWords.has(it) && p.words.has(it))
}

/**
 * An F1 programme ("Formule 1", "F1", "Grand Prix") for this session. When the title names a session
 * ("GP van Abu Dhabi: Race", "Vrije training 2") it has to be this one.
 */
function isSession(s: F1Session, p: Programme): boolean {
  if (!f1Words.some((it) => p.has(it))) return false
  const sprint = p.has('sprint')
  const quali = qualiWords.some((it) => p.has(it))
  const kinds = new Set<SessionKind>()
  if (sprint && quali) kinds.add(SessionKind.SPRINT_QUALIFYING)
  else if (sprint) kinds.add(SessionKind.SPRINT)
  else if (quali) kinds.add(SessionKind.QUALIFYING)
  if (practiceWords.some((it) => p.has(it))) kinds.add(SessionKind.PRACTICE)
  if (!sprint && raceWords.some((it) => p.has(it))) kinds.add(SessionKind.RACE)
  if (kinds.size > 0 && !kinds.has(s.kind)) return false
  const m = practiceNumber.find(p.text)
  const number = m === null ? null : Number(m.groupValues[1])
  return s.kind !== SessionKind.PRACTICE || number === null || s.number === 0 || number === s.number
}

function minStart(events: SportEvent[]): number {
  let m = events[0]!.start
  events.forEach((e) => { if (e.start < m) m = e.start })
  return m
}

/** The last moment a programme may begin: a tournament's session can be joined until it ends. */
function maxStart(events: SportEvent[]): number {
  let m = 0
  events.forEach((e) => { m = Math.max(m, e.sport === Sport.TOURNAMENT ? e.end : e.start) })
  return m
}

/**
 * Finds the channels that show a match or an F1 session, from the guide's titles. Guides write a match
 * in many ways: "UEFA Champions League" with "Arsenal - Real Madrid" below it, "Fudbal - Liga šampiona:
 * Borussia Dortmund - Inter", "PSV x Atlético de Madrid - Ao Vivo". Both clubs have to be named and the
 * programme has to be on at kick-off; highlights, studio shows and radio commentary never count.
 */
export const MatchFinder = {
  /** The channels showing each event, by event id, in the order to offer them. Events nobody shows are left out. */
  find(events: SportEvent[], guide: GuideItem[], language: string = 'nl', then: readonly string[] = ['en']): Map<string, EventVersion[]> {
    const out = new Map<string, EventVersion[]>()
    if (events.length === 0) return out
    const from = minStart(events) - 30 * MIN
    const to = maxStart(events) + 20 * MIN
    const near = guide.filter((it) => it.stop > from && it.start <= to).map((it) => new Programme(it))
    const tennis = events.filter((it) => it.tournament?.kind === SportKind.TENNIS)
    events.forEach((e) => {
      // A guide that says no more than "Tennis" means the only tournament there is.
      const alone = tennis.length === 1 || e.tournament?.kind !== SportKind.TENNIS
      const channels = groupBy(near.filter((it) => matchesProgramme(e, it, alone)), (it) => it.item.channelKey)
      const found = sortedBy(
        Array.from(channels.values()).map((on) => {
          const it = on[0]!
          // An evening of darts may be two programmes on one channel: it is on there from the first to the last.
          let start = it.item.start
          let stop = it.item.stop
          if (it.item.eventChannel) {
            start = e.start
            stop = e.end
          } else if (e.sport === Sport.TOURNAMENT) {
            start = Math.min(...on.map((p) => p.item.start))
            stop = Math.max(...on.map((p) => p.item.stop))
          }
          return new EventVersion(it.item.channelKey, it.item.channelName, it.item.country, MatchFinder.languageOf(it.item.country, it.item.channelName), start, stop)
        }),
        (it) => order(it.language, language, then),
      )
      out.set(e.id, found)
    })
    Array.from(out.keys()).forEach((k) => { if (out.get(k)!.length === 0) out.delete(k) })
    return out
  },

  matches(event: SportEvent, item: GuideItem, alone: boolean = true): boolean {
    return matchesProgramme(event, new Programme(item), alone)
  },

  /**
   * Matches the guide names only by their league: on a Friday night ten Keuken Kampioen Divisie matches are
   * played, and the guide has "Keuken Kampioen Divisie" on ESPN 2, 3 and 4 without the clubs. For each match
   * no programme names, the league's programmes on at kick-off that no named match took: the channels it may
   * be on. Not sure, so they are marked [EventVersion.guess] and offered together.
   */
  round(events: SportEvent[], guide: GuideItem[], found: Map<string, EventVersion[]>, language: string = 'nl', then: readonly string[] = ['en']): Map<string, EventVersion[]> {
    const out = new Map<string, EventVersion[]>()
    const open = events.filter((it) => it.sport === Sport.SOCCER && !found.has(it.id) && it.home !== null && it.away !== null)
    if (open.length === 0) return out
    const programmes = guide.map((it) => new Programme(it))
    open.forEach((e) => {
      const league = Names.fold(e.leagueName).split(' ').filter((it) => it.length > 0)
      const taken = new Set<string>()
      events.filter((it) => it.league === e.league && found.has(it.id) && Math.abs(it.start - e.start) < 3 * 60 * MIN)
        .forEach((it) => (found.get(it.id) ?? []).forEach((v) => taken.add(v.channelKey)))
      const guesses = sortedBy(
        distinctBy(
          programmes.filter((p) =>
            league.length > 0 && onTime(e, p.item) && minutesOf(p.item) >= 40 && p.aboutTheMatch &&
            containsAll(p.words, league) && !taken.has(p.item.channelKey),
          ).map((it) => version(it.item, true)),
          (it) => it.channelKey,
        ),
        (it) => order(it.language, language, then),
      )
      // Last: a show that switches between all the round's matches ("ESPN Schakelen"): its goals, not all of it.
      const switching = programmes.filter((p) => onTime(e, p.item) && switchWords.some((w) => p.has(w)) && !taken.has(p.item.channelKey))
        .map((it) => version(it.item, true, true))
      const all = distinctBy(guesses.concat(switching), (it) => it.channelKey)
      if (all.some((it) => !it.switching)) out.set(e.id, all)
    })
    return out
  },

  /**
   * Played matches that the guide shows again later: each programme with the match it is, when it began at
   * least an hour after kick-off (a match that starts late on air is still live). Guides that keep the clubs
   * out of the title and subtitle name them in the description ("Verslag van de wedstrijd AZ - SK Sturm Graz").
   */
  repeats(played: SportEvent[], guide: GuideItem[]): Array<[GuideItem, SportEvent]> {
    const matches = played.filter((it) => it.sport === Sport.SOCCER && it.home !== null && it.away !== null)
    const out: Array<[GuideItem, SportEvent]> = []
    if (matches.length === 0) return out
    // Every word of every club: a programme without one of them is skipped before the full check.
    const clubWords = new Set<string>()
    matches.forEach((e) => {
      ;[e.home!, e.away!].forEach((t) => {
        t.aliases.concat([t.name, t.shortName]).forEach((n) => {
          Names.fold(n).split(' ').forEach((w) => {
            if (w.length >= 2 && !Names.clubWords.has(w)) clubWords.add(w)
          })
        })
      })
    })
    guide.forEach((item) => {
      if (minutesOf(item) < 40) return
      const blank = item.subtitle === null || trim(item.subtitle).length === 0
      const p = new Programme(blank ? item.copy({ subtitle: item.description === null ? null : item.description.slice(0, 160) }) : item)
      let any = false
      p.words.forEach((w) => { if (clubWords.has(w)) any = true })
      if (!any || !p.aboutTheMatch) return
      const e = matches.find((m) => item.start >= m.start + 60 * MIN && named(m.home!, p) && named(m.away!, p))
      if (e !== undefined) out.push([item, e])
    })
    return out
  },

  /** The language a channel speaks, from its country: "NL" -> "nl", "BE" -> "nl-BE" (or "fr" for a French one), "UK" -> "en". */
  languageOf(country: string | null, channelName: string = ''): string | null {
    const c = country === null ? '' : trim(country).toUpperCase()
    if (c.length === 0) return null
    const name = Names.fold(channelName)
    const tagged = (code: string): boolean => new Regex(`(^|\\s)${code}($|\\s)`).containsMatchIn(name)
    switch (c) {
      case 'NL': return 'nl'
      case 'BE':
        return tagged('fr') || ['rtbf', 'la une', 'tipik', 'la trois', 'rtl tvi', 'club rtl', 'plug rtl', 'ln24'].some((it) => name.indexOf(it) >= 0) ? 'fr' : 'nl-BE'
      case 'UK': case 'GB': case 'IE': case 'US': case 'CA': case 'AU': case 'NZ': case 'EN': return 'en'
      case 'DE': case 'AT': return 'de'
      case 'CH':
        if (tagged('fr') || name.split(' ').indexOf('rts') >= 0) return 'fr'
        if (tagged('it') || name.split(' ').indexOf('rsi') >= 0) return 'it'
        return 'de'
      case 'FR': return 'fr'
      case 'ES': case 'MX': case 'AR': return 'es'
      case 'IT': return 'it'
      case 'PT': case 'BR': return 'pt'
      default: return Country.ofCode(c)?.language?.iso ?? c.toLowerCase()
    }
  },
}
