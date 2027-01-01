import { Country } from '../../core/Country'
import { BE, BS, Regex, trim } from '../../core/Kt'
import { distinct, distinctBy, groupBy, sortedBy } from '../../kit/collections'
import { TimeSlicer } from '../../kit/scope'
import { substringBefore } from '../../kit/strings'
import { F1Session, SessionKind, Sport, SportEvent, SportKind, Team } from './Model'
import { EventChannels } from './EventChannels'
import { FightNight } from './FightNight'
import { GrandPrix } from './GrandPrix'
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
    /** The programme's picture in the guide. */
    readonly image: string | null = null,
  ) {}

  /** `copy(subtitle = ...)` */
  copy(c: { subtitle?: string | null }): GuideItem {
    return new GuideItem(
      this.channelKey, this.channelName, this.country, this.start, this.stop, this.title,
      c.subtitle !== undefined ? c.subtitle : this.subtitle, this.description, this.category, this.eventChannel, this.image,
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
    /** The picture the guide has of it on this channel. */
    readonly image: string | null = null,
  ) {}
}

const MIN = 60_000

/** Shows about matches rather than the match: looked for inside words ("ZDFsportstudio", "Radiocronaca"). */
const notTheMatchStems = [
  'highlight', 'hoogtepunt', 'samenvatting', 'studio', 'radio', 'magazin', 'zusammenfassung', 'resumen', 'sintesi',
  'terugblik', 'voorbeschouwing', 'nabeschouwing', 'praat', 'analys', 'analis', 'talkshow', 'wiederholung', 'herhaling',
  'resumo', 'jaaroverzicht',
]

/** The same, as whole words or phrases. */
const notTheMatchWords = [
  'matchday', 'goals show', 'goal show', 'preview', 'review', 'recap', 'replay', 'reprise', 'konferenz', 'multi',
  'melhores momentos', 'compacto', 'best of', 'classic', 'classics', 'legends', 'documentary', 'doc', 'docu',
  'academy', 'f2', 'f3', 'formula 2', 'formula 3', 'formule 2', 'formule 3', 'formula e', 'formel e', 'formule e', 'formel 2', 'formel 3',
  'faster food', 'slipstream', 'confidential', 'esports', 'virtual', 'kids', 'hlts', 'resume', 'extraits', 'ozet', 'ozeti', 'ozetler', 'tekrar',
  'redzone', 'red zone',
]

/** What guides write with a match shown again. */
const againWords = ['rerun', 'repeat', 'rediffusion', 'redifusion', 'repeticion', 'wdh', 'as live', 'delayed', 'relive', 'throwback']

/** Shows about football, by their title: what their description names is talked about, not shown. */
const talkTitles = [
  'show', 'news', 'nieuws', 'journaal', 'tonight', 'today', 'this week', 'weekly', 'debate', 'podcast', 'countdown', 'build up',
  'press conference', 'persconferentie', 'pressekonferenz', 'conference de presse', 'rueda de prensa', 'special', 'story',
  'match of the day', 'soccer saturday', 'super sunday matchday',
]

/** A description with one of these is of a summary, a talk show or another team of the same clubs. */
const notLiveWords = [
  'highlights', 'hoogtepunten', 'samenvatting', 'samenvattingen', 'zusammenfassung', 'resumen', 'resume', 'temps forts', 'sintesi', 'ozet',
  'ozeti', 'look ahead', 'looks ahead', 'looking ahead', 'look back', 'looks back', 'looking back', 'preview', 'previews', 'vooruitblik',
  'blikt vooruit', 'terugblik', 'blikt terug', 'voorbeschouwing', 'nabeschouwing', 'reaction to', 'reacts to', 'discuss', 'discusses',
  'women', 'womens', 'vrouwen', 'frauen', 'feminin', 'feminine', 'femenino', 'femminile', 'kadin', 'kadinlar', 'u17', 'u18', 'u19', 'u21',
  'u23',
]

/** How many channels that may show a match are offered next to the ones that do. */
const MAYBE = 8

const sides = /\s(-|–|vs\.?|v)\s/
const races = /\b(race|grand prix|gp)\b/i

const notTheMatchCategories = ['talk', 'documenta', 'doku', 'nieuws', 'news', 'radio', 'portrat']

const f1Names = [
  'f1', 'formule 1', 'formula 1', 'formel 1', 'formula one', 'formula uno', 'formula um', 'formule un',
]

/** What other sports have as well: on its own it says Formula 1 only with the place of this one. */
const grandPrixWords = [
  'grand prix', 'gp', 'gran premio', 'grande premio', 'grote prijs', 'grosser preis', 'grosse preis', 'grossen preis', 'buyuk odulu',
]

/** Races and Grands Prix that are not Formula 1: motorbikes, sailing, horses. */
const otherRaces = [
  'motogp', 'moto gp', 'moto2', 'moto 2', 'moto3', 'moto 3', 'motoe', 'worldsbk', 'superbike', 'superbikes', 'supersport', 'supercup', 'porsche',
  'indycar', 'nascar', 'motocross', 'sidecarcross', 'mxgp', 'enduro', 'trial', 'supermoto', 'speedway', 'truck', 'trucks', 'karting', 'f4',
  'formula 4', 'formel 4', 'formule 4', 'historique', 'historic', 'sailgp', 'sail', 'sailing', 'zeilen', 'segeln', 'voile', 'vela', 'h2o', 'f1h2o',
  'powerboat', 'aquabike', 'fei', 'jumping',
]

/** Shows about Formula 1 rather than a session. */
const aboutF1 = [
  'show', 'on board', 'mag', 'lundi grand prix', 'l annee', 'story', 'front row', 'onboards', 'podcast', 'special', 'motonautisme', 'best race', 'melhores', 'vamos falar', 'codigo f1', 'em 30', 'paddock',
  'build up', 'pre race', 'post race', 'warm up', 'press conference', 'persconferentie', 'pressekonferenz', 'conferenza stampa',
  'conference de presse', 'rueda de prensa', 'conferencia de prensa',
]

const raceWords = [
  'race', 'rennen', 'gara', 'carrera', 'course', 'corrida', 'yaris', 'yarisi',
]
const qualiWords = [
  'qualifying', 'kwalificatie', 'qualifikation', 'qualifiche', 'qualifica', 'qualificacao', 'qualificacoes', 'clasificacion', 'qualifications',
  'qualificatifs', 'quali', 'shootout', 'siralama',
]
const practiceWords = [
  'practice', 'training', 'trainingen', 'libres', 'libere', 'entrenamientos', 'treino', 'treinos', 'antrenman', 'fp1', 'fp2', 'fp3',
]
const practiceNumber = new Regex(`${BS}(?:fp|practice|training|libres|libere|livres?|antrenman)\\s?([1-3])${BE}`)

/** "1. Training", once the 1 of "Formel 1" is gone. */
const numberFirst = new Regex(`${BS}([1-3]) (?:freies )?(?:training|antrenman|vrije training)${BE}`)

/** A title that says who plays: "Edmonton at Columbus", "Ravens - Browns". */
const saysWho = /\s(?:-|–|—|@|at|v|vs\.?|x|\/)\s/i

const switchWords = ['schakelen', 'konferenz', 'goal rush', 'multiplex']

/** A guide item with its title and subtitle folded once ("Bodø/Glimt" -> "bodo glimt"). */
class Programme {
  readonly text: string
  readonly words: Set<string>
  private about: boolean | null = null
  private sport: SportKind | null | undefined = undefined
  private toldWords: Set<string> | null = null
  private leaves: boolean | null = null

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

  private get description(): string {
    return ' ' + Names.fold((this.item.description ?? '').slice(0, 200)) + ' '
  }

  get told(): Set<string> {
    if (this.toldWords === null) this.toldWords = new Set(this.description.split(' ').filter((w) => w.length > 0))
    return this.toldWords
  }

  /**
   * Whether its description may say which football match this is: long enough, no show about matches or another
   * sport by its title, and a title that does not say itself who plays.
   */
  get leavesItToTheDescription(): boolean {
    if (this.leaves === null) {
      const item = this.item
      this.leaves = item.description !== null && trim(item.description).length > 0 && minutesOf(item) >= 40 && this.aboutTheMatch &&
        (this.kind === null || this.kind === SportKind.FOOTBALL) &&
        !saysWho.test([item.title, item.subtitle].filter((s) => s !== null).join(' ')) &&
        !talkTitles.concat(againWords, switchWords).some((it) => this.has(it)) && this.toldLive()
    }
    return this.leaves
  }

  private toldLive(): boolean {
    const text = this.description
    return !notLiveWords.concat(againWords).some((it) => text.indexOf(' ' + it + ' ') >= 0)
  }
}

const minutesOf = (item: GuideItem): number => Math.floor((item.stop - item.start) / MIN)

function version(item: GuideItem, guess: boolean = false, switching: boolean = false): EventVersion {
  return new EventVersion(item.channelKey, item.channelName, item.country, MatchFinder.languageOf(item.country, item.channelName), item.start, item.stop, guess, switching)
}

/** On at the start: begins at most twenty minutes after it, and is not over by then. */
function onTime(e: SportEvent, item: GuideItem): boolean {
  return item.start <= e.start + 20 * MIN && item.stop > e.start
}

/** The same for a tournament's session, which is hours long, so a channel may join halfway: on for a good part of it. */
function inTime(e: SportEvent, item: GuideItem): boolean {
  if (e.tournament === null) return onTime(e, item)
  return Math.min(item.stop, e.end) - Math.max(item.start, e.start) >= 30 * MIN && item.start >= e.start - 90 * MIN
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
  'masters', 'wdf', 'lakeside', 'world series', 'grand prix', 'seniors', 'youth', 'modus', 'helden']

/** Whether the programme shows (a part of) this session: the same sport, and not naming another tournament. */
function isTournament(t: Tournament, p: Programme, alone: boolean): boolean {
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
  if (!inTime(e, item)) return false
  const t = e.tournament
  if (t !== null) return minutes >= 40 && p.aboutTheMatch && isTournament(t, p, alone)
  if (e.sport === Sport.F1) {
    if (e.f1 === null) return false
    return minutes >= 30 && p.aboutTheMatch && isSession(e.f1, e.start, p)
  }
  const home = e.home
  const away = e.away
  if (home === null || away === null) return false
  // A match takes two hours on air; anything much shorter is a news item or a summary.
  // Leagues share names ("Rangers", "Panthers"), so for the other sports the whole name has to be there,
  // and a programme that says it is another sport is not it.
  const strict = e.sport === Sport.OTHER
  return minutes >= 40 && p.aboutTheMatch && (!strict || SportTile.fits(p.kind, e)) &&
    ((named(home, p, strict) && named(away, p, strict)) || (strict && p.kind !== null && saidShort(home, away, p)))
}

function containsAll(words: Set<string>, parts: string[]): boolean {
  return parts.every((w) => words.has(w))
}

/**
 * Whether the programme names [team]: one of its names with all its words (club words like FC left out,
 * so "Arsenal FC" is Arsenal), or a word only that club has ("Dortmund" for Borussia Dortmund).
 */
function named(team: Team, p: Programme, strict: boolean = false): boolean {
  return namedIn(team, p.words, strict)
}

function namedIn(team: Team, words: Set<string>, strict: boolean): boolean {
  const club = wordsOf(team)
  if (club.names.some((it) => containsAll(words, it))) return true
  return !strict && club.onlyIts.some((it) => words.has(it))
}

/**
 * A football match only the description names: Sky Sports has "Friday Night Football" with "Leeds United play host to
 * Everton at Elland Road" below it. Both clubs have to be there, and the programme has to be on for a good part of it.
 */
function told(e: SportEvent, p: Programme): boolean {
  if (e.sport !== Sport.SOCCER || e.home === null || e.away === null) return false
  if (!onTime(e, p.item) || p.item.start < e.start - 180 * MIN || p.item.stop < e.start + 60 * MIN) return false
  return p.leavesItToTheDescription && namedIn(e.home, p.told, false) && namedIn(e.away, p.told, false)
}

/** Whether the programme shows [e], by its title or else by its description, when that is about no other match of [events]. */
function shows(e: SportEvent, p: Programme, alone: boolean, events: SportEvent[]): boolean {
  return matchesProgramme(e, p, alone) || (told(e, p) && !events.some((o) => o.id !== e.id && told(o, p)))
}

/** Team.names and Team.onlyIts. Kept: every programme of the guide is held against them. */
const clubs = new WeakMap<Team, { names: string[][]; onlyIts: string[] }>()

function wordsOf(team: Team): { names: string[][]; onlyIts: string[] } {
  let has = clubs.get(team)
  if (has === undefined) {
    has = {
      names: team.aliases.map((a) => Names.fold(a).split(' ').filter((it) => it.length > 0 && !Names.clubWords.has(it))).filter((it) => it.length > 0),
      onlyIts: [team.name, team.shortName].map((it) => Names.fold(it).split(' ')).reduce((a, b) => a.concat(b), [] as string[])
        .filter((it) => it.length >= 4 && !Names.clubWords.has(it) && !Names.commonWords.has(it)),
    }
    clubs.set(team, has)
  }
  return has
}

/**
 * The shorter ways guides write a match of those sports, for a programme that says it is that sport: by a word of
 * each club or where it is from ("Castres / Bordeaux-Bègles", "Edmonton at Columbus"), or "NFL" with the clubs in
 * the description only.
 */
function saidShort(home: Team, away: Team, p: Programme): boolean {
  if (switchWords.some((it) => p.has(it))) return false
  const h = ownWords(home)
  const a = ownWords(away)
  if (h.some((it) => a.indexOf(it) < 0 && p.words.has(it)) && a.some((it) => h.indexOf(it) < 0 && p.words.has(it))) return true
  const title = [p.item.title, p.item.subtitle].filter((s) => s !== null).join(' ')
  if (saysWho.test(title)) return false
  const said = new Set(Names.fold((p.item.description ?? '').slice(0, 200)).split(' '))
  return called(home, said) && called(away, said)
}

function ownWords(team: Team): string[] {
  return team.aliases.concat(team.place === null ? [] : [team.place])
    .map((it) => Names.fold(it).split(' ')).reduce((x, y) => x.concat(y), [] as string[])
    .filter((it) => it.length >= 4 && !Names.clubWords.has(it) && !Names.commonWords.has(it))
}

function called(team: Team, words: Set<string>): boolean {
  return team.aliases.concat(team.place === null ? [] : [team.place])
    .map((a) => Names.fold(a).split(' ').filter((it) => it.length > 0 && !Names.clubWords.has(it)))
    .some((it) => it.length > 0 && containsAll(words, it))
}

/**
 * An F1 programme ("Formule 1", "F1", "Grand Prix") for this session. When the title names a session
 * ("GP van Abu Dhabi: Race", "Vrije training 2") it has to be this one.
 */
function isSession(s: F1Session, start: number, p: Programme): boolean {
  const f1 = f1Names.some((it) => p.has(it))
  if (!f1 && (!grandPrixWords.some((it) => p.has(it)) || (p.kind !== null && p.kind !== SportKind.MOTORSPORT))) return false
  if (otherRaces.some((it) => p.has(it)) || aboutF1.some((it) => p.has(it))) return false
  // The replays of a season run all weekend: one that names another Grand Prix is not this one.
  const here = GrandPrix.isIn(s.grandPrix, p.text)
  if (here === false || (!f1 && here !== true)) return false
  // Nor is one of another year, and a race takes more than an hour: shorter is its summary.
  const years = p.text.split(' ').filter((it) => /^(?:19|20)\d\d$/.test(it)).map(Number)
  if (years.length > 0 && years.indexOf(new Date(start).getUTCFullYear()) < 0) return false
  const minutes = minutesOf(p.item)
  const sprint = p.has('sprint')
  const quali = qualiWords.some((it) => p.has(it))
  const kinds = new Set<SessionKind>()
  if (sprint && quali) kinds.add(SessionKind.SPRINT_QUALIFYING)
  else if (sprint) kinds.add(SessionKind.SPRINT)
  else if (quali) kinds.add(SessionKind.QUALIFYING)
  if (practiceWords.some((it) => p.has(it))) kinds.add(SessionKind.PRACTICE)
  if (!sprint && raceWords.some((it) => p.has(it))) kinds.add(SessionKind.RACE)
  if (kinds.size === 0 ? minutes < 45 : !kinds.has(s.kind)) return false
  if (s.kind === SessionKind.RACE && minutes < 65) return false
  const m = practiceNumber.find(p.text) ?? numberFirst.find(f1Names.reduce((t, n) => t.replace(' ' + n + ' ', ' '), p.text))
  const number = m === null ? null : Number(m.groupValues[1])
  return s.kind !== SessionKind.PRACTICE || number === null || s.number === 0 || number === s.number
}

/** The programmes on at the time of one of [events]: only those are read, the rest of a day's guide is not. */
function during(events: SportEvent[]): (it: GuideItem) => boolean {
  return (it) => events.some((e) => inTime(e, it))
}

/** A guide that says no more than "Tennis" means the only tournament there is. */
function onlyOne(events: SportEvent[], e: SportEvent): boolean {
  return e.tournament?.kind !== SportKind.TENNIS || events.filter((it) => it.tournament?.kind === SportKind.TENNIS).length === 1
}

/** The channels of the programmes that show [e], in the order to offer them. */
function channelsOf(e: SportEvent, shown: Programme[], language: string, then: readonly string[]): EventVersion[] {
  const all = sortedBy(
    Array.from(groupBy(shown, (it) => it.item.channelKey).values()).map((on) => {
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
      return new EventVersion(it.item.channelKey, it.item.channelName, it.item.country, MatchFinder.languageOf(it.item.country, it.item.channelName), start, stop, false, false, on.find((p) => p.item.image !== null)?.item.image ?? null)
    }),
    (it) => order(it.language, language, then),
  )
  return e.tournament?.kind === SportKind.DARTS ? oneStage(all) : all
}

/** Darts has one stage, so a row of event channels adds nothing to an ordinary channel: without one, the first of them. */
function oneStage(list: EventVersion[]): EventVersion[] {
  const ordinary = list.filter((it) => !EventChannels.isNumbered(it.channelName))
  return ordinary.length > 0 ? ordinary : list.slice(0, 1)
}

/** The football matches no programme names. */
function unnamed(events: SportEvent[], found: Map<string, EventVersion[]>): SportEvent[] {
  return events.filter((it) => it.sport === Sport.SOCCER && !found.has(it.id) && it.home !== null && it.away !== null)
}

/** The channels [e] may be on (see [MatchFinder.round]); empty when there is no more than a show that switches. */
function guessesOf(e: SportEvent, events: SportEvent[], programmes: Programme[], found: Map<string, EventVersion[]>, language: string, then: readonly string[]): EventVersion[] {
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
  return all.some((it) => !it.switching) ? all : []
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
    const near = guide.filter(during(events)).map((it) => new Programme(it))
    events.forEach((e) => {
      const alone = onlyOne(events, e)
      const found = channelsOf(e, near.filter((it) => shows(e, it, alone, events)), language, then)
      if (found.length > 0) out.set(e.id, found)
    })
    return out
  },

  /**
   * [find], and [round] for the matches it did not find, in short turns. A match that was found has after its
   * channels the ones that only name its league, as a guess: one of them may show it too, in another language. A guide has tens of thousands of
   * programmes; in one go that held up the remote for seconds on a TV, every minute. Kotlin does it on
   * Dispatchers.Default.
   */
  async inTurns(events: SportEvent[], guide: GuideItem[], language: string, then: readonly string[], slice: TimeSlicer = new TimeSlicer()): Promise<Map<string, EventVersion[]>> {
    const out = new Map<string, EventVersion[]>()
    if (events.length === 0) return out
    const near = await slice.map(await slice.filter(guide, during(events)), (it) => new Programme(it))
    for (const e of events) {
      const alone = onlyOne(events, e)
      const found = channelsOf(e, await slice.filter(near, (it) => shows(e, it, alone, events)), language, then)
      if (found.length > 0) out.set(e.id, found)
    }
    const guesses = new Map<string, EventVersion[]>()
    for (const e of unnamed(events, out)) {
      if (slice.due()) await slice.rest()
      const all = guessesOf(e, events, near, out, language, then)
      if (all.length > 0) guesses.set(e.id, all)
    }
    for (const e of events.filter((it) => it.sport === Sport.SOCCER && out.has(it.id))) {
      if (slice.due()) await slice.rest()
      guesses.set(e.id, out.get(e.id)!.concat(guessesOf(e, events, near, out, language, then).filter((it) => !it.switching).slice(0, MAYBE)))
    }
    guesses.forEach((v, id) => out.set(id, v))
    return out
  },

  matches(event: SportEvent, item: GuideItem, alone: boolean = true): boolean {
    const p = new Programme(item)
    return matchesProgramme(event, p, alone) || told(event, p)
  },

  /**
   * Matches the guide names only by their league: on a Friday night ten Keuken Kampioen Divisie matches are
   * played, and the guide has "Keuken Kampioen Divisie" on ESPN 2, 3 and 4 without the clubs. For each match
   * no programme names, the league's programmes on at kick-off that no named match took: the channels it may
   * be on. Not sure, so they are marked [EventVersion.guess] and offered together.
   */
  round(events: SportEvent[], guide: GuideItem[], found: Map<string, EventVersion[]>, language: string = 'nl', then: readonly string[] = ['en']): Map<string, EventVersion[]> {
    const out = new Map<string, EventVersion[]>()
    const open = unnamed(events, found)
    if (open.length === 0) return out
    const programmes = guide.filter(during(events)).map((it) => new Programme(it))
    open.forEach((e) => {
      const all = guessesOf(e, events, programmes, found, language, then)
      if (all.length > 0) out.set(e.id, all)
    })
    return out
  },

  /** Whether a title names the two sides of a match ("Ajax - PSV"). */
  twoSides(title: string): boolean {
    return sides.test(title)
  },

  /**
   * Whether a sport programme can be the match or race itself, live: it names two sides or a race, lasts long
   * enough, and is no summary, talk show, match shown again or match of years ago. What alerts can be had for.
   */
  mayBeLive(title: string, subtitle: string | null, categories: string | null, start: number, stop: number): boolean {
    const match = sides.test(title)
    if ((!match && !races.test(title)) || Math.floor((stop - start) / MIN) < (match ? 40 : 30)) return false
    const p = new Programme(new GuideItem('', '', null, start, stop, title, subtitle, null, categories === null ? null : categories.replace(/\|/g, ' ')))
    const named = (title.match(/\b(19|20)\d\d\b/g) ?? []).reduce((y, it) => Math.max(y, parseInt(it, 10)), 0)
    return p.aboutTheMatch && !againWords.some((it) => p.has(it)) && (named === 0 || named >= new Date(start).getFullYear() - 1)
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
