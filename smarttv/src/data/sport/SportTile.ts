import { Regex } from '../../core/Kt'
import type { ProgrammeEntity } from '../db/Entities'
import { Leagues, Sport, SportEvent, SportKind, Team } from './Model'
import { Names } from './Names'

/** Each sport by the words guides use for it, folded, the ones that hold another's word first ("american football"). */
const words: Array<[SportKind, Regex]> = ([
  [SportKind.OTHER, 'tafeltennis|table tennis|tischtennis|beach ?soccer|beach ?volley'],
  [SportKind.DARTS, 'darts?|darten|pdc|dartspitze'],
  [SportKind.SNOOKER, 'snooker|biljart(en)?|billard|billiards?|poolbiljart|bilardo|billar'],
  [SportKind.AMERICAN_FOOTBALL, 'american football|nfl|super ?bowl|college football|futbol americano|football americain|amerikan futbolu'],
  [SportKind.RUGBY, 'rugby|six nations|top 14'],
  [SportKind.BASKETBALL, 'basketba(l|ll)|basket|basquet|baloncesto|basketbol|nba|euroleague|wnba'],
  [SportKind.ICE_HOCKEY, 'ijshockey|ice hockey|eishockey|nhl|hockey sur glace|hockey sobre hielo|buz hokeyi'],
  [SportKind.HOCKEY, 'hockey|hokey|feldhockey'],
  [SportKind.TENNIS, 'tennis|tenis|atp|wta|wimbledon|roland garros'],
  [SportKind.GOLF, 'golf|pga|ryder cup|masters tournament'],
  [SportKind.CYCLING, 'wielrennen|wielersport|wielren|cycling|radsport|radfahren|cyclisme|ciclismo|bisiklet|veldrijden|cyclo ?cross|vtt|mountainbike|tour de france|giro d italia|vuelta'],
  [SportKind.FIGHTING, 'boksen|boxing|boxen|boxe|boxeo|boks|ufc|mma|kickboksen|kickboxing|muay thai|glory|wrestling|worstelen|wwe|judo|vechtsport|martial arts|kampfsport'],
  [SportKind.WINTER, 'schaatsen|skating|eisschnelllauf|patinage|ski|skien|alpineskien|skiing|slalom|vierschanzentournee|sci alpino|sci di fondo|salto con gli sci|esqui|biathlon|bobslee|bobsleigh|snowboard|wintersport|winter sports?|schansspringen|skispringen|ski jumping|langlaufen'],
  [SportKind.ATHLETICS, 'atletiek|athletics|leichtathletik|athletisme|atletismo|atletizm|marathon'],
  [SportKind.MOTORSPORT, 'motorsport|motorsports|autosport|motorracing|motor racing|formule [1234e]|formula [1234e]|formel [1234e]|formula one|f1|motogp|moto[23]|superbikes?|nascar|indycar|rally|rallye|ralis|wrc|wec|dtm|le mans|motociclismo|automobilismo|desporto motorizado|grand prix'],
  [SportKind.FOOTBALL, 'voetbal|voetbalwedstrijd|football|soccer|fussball|futbol|futebol|futbal|calcio|champions league|europa league|conference league|nations league|eredivisie|eerste divisie|keuken kampioen|knvb beker|premier league|fa cup|carabao cup|efl|bundesliga|dfb pokal|la ?liga|copa del rey|serie a|coppa italia|ligue 1|super lig'],
] as Array<[SportKind, string]>).map(([kind, any]): [SportKind, Regex] => [kind, new Regex(`(^| )(${any})( |$)`)])

function kindIn(text: string): SportKind | null {
  if (text.length === 0) return null
  const found = words.find((it) => it[1].containsMatchIn(text))
  return found === undefined ? null : found[0]
}

/** The two colours of a sport's own design, from the top left to the bottom right. */
const looks: Record<string, [string, string]> = {
  FOOTBALL: ['#1d5a3c', '#0f2a2a'],
  MOTORSPORT: ['#1a2340', '#34101c'],
  TENNIS: ['#4a5a1e', '#15302a'],
  // The green of Paddy Power, whose name the worlds carry.
  DARTS: ['#0d5a41', '#11202c'],
  SNOOKER: ['#14523f', '#1c1a2c'],
  CYCLING: ['#6b5418', '#1d2433'],
  GOLF: ['#2f5d34', '#14262b'],
  BASKETBALL: ['#7a3f1c', '#231a2c'],
  ICE_HOCKEY: ['#285573', '#141c33'],
  HOCKEY: ['#1f4f6b', '#12302a'],
  RUGBY: ['#3b4d24', '#1a2030'],
  AMERICAN_FOOTBALL: ['#59351f', '#17222f'],
  FIGHTING: ['#5c1f2b', '#17161f'],
  WINTER: ['#3b6079', '#182038'],
  ATHLETICS: ['#74402a', '#1c2236'],
  OTHER: ['#2b3f63', '#1b1836'],
}

type Hsl = [number, number, number]

const usable = (c: Hsl): boolean => c[1] > 0.25 && c[2] < 0.93 && c[2] > 0.06

/** How far two hues are from each other on the colour circle, 0 to 0.5. */
function apart(a: number, b: number): number {
  const d = Math.abs(a - b)
  return Math.min(d, 1 - d)
}

/** "e20520" as hue, saturation and lightness, each 0 to 1; null when it is no colour. */
function hsl(hex: string | null | undefined): Hsl | null {
  if (hex === null || hex === undefined) return null
  const s = hex.charAt(0) === '#' ? hex.slice(1) : hex
  if (!/^[0-9a-fA-F]{6}$/.test(s)) return null
  const r = parseInt(s.slice(0, 2), 16) / 255
  const g = parseInt(s.slice(2, 4), 16) / 255
  const b = parseInt(s.slice(4, 6), 16) / 255
  const max = Math.max(r, g, b)
  const min = Math.min(r, g, b)
  const l = (max + min) / 2
  const d = max - min
  if (d === 0) return [0, 0, l]
  const sat = l > 0.5 ? d / (2 - max - min) : d / (max + min)
  const hue = (max === r ? (g - b) / d + (g < b ? 6 : 0) : max === g ? (b - r) / d + 2 : (r - g) / d + 4) / 6
  return [hue, sat, l]
}

function hexOf(h: number, s: number, l: number): string {
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s
  const p = 2 * l - q
  const part = (at: number): string => {
    const t = at < 0 ? at + 1 : at > 1 ? at - 1 : at
    const v = t < 1 / 6 ? p + (q - p) * 6 * t : t < 1 / 2 ? q : t < 2 / 3 ? p + (q - p) * (2 / 3 - t) * 6 : p
    return Math.round(v * 255).toString(16).padStart(2, '0')
  }
  return '#' + part(h + 1 / 3) + part(h) + part(h - 1 / 3)
}

const present = (list: Array<Hsl | null>): Hsl[] => list.filter((it): it is Hsl => it !== null)

/**
 * How a sport tile looks when the guide has no picture for it: the two clubs in their own colours, or the
 * sport's own design. Pure rules, the same in both apps; the drawing is in SportArt.
 */
export const SportTile = {
  /** Which sport a programme says it is, by its categories and else by its title; null when it doesn't say. */
  kindOf(categories: readonly string[], title: string | null, subtitle: string | null = null): SportKind | null {
    return kindIn(Names.fold(categories.join(' '))) ?? kindIn(Names.fold([title, subtitle].filter((it) => it !== null).join(' ')))
  },

  /** Whether something else than motor racing is known to be on: [on] by the scoreboard, [now] by the guide. Not known: false. */
  otherSport(on: SportEvent | null, now: ProgrammeEntity | null): boolean {
    const kind = on !== null ? SportTile.kindOfEvent(on) : now !== null ? SportTile.kindOf(now.categories != null ? now.categories.split('|') : [], now.title, now.subtitle) : null
    return kind !== null && kind !== SportKind.MOTORSPORT
  },

  kindOfEvent(e: SportEvent): SportKind {
    if (e.sport === Sport.SOCCER) return SportKind.FOOTBALL
    if (e.sport === Sport.F1) return SportKind.MOTORSPORT
    if (e.sport === Sport.TOURNAMENT) return e.tournament?.kind ?? SportKind.OTHER
    return Leagues.other.find((it) => it.code === e.league)?.kind ?? SportKind.OTHER
  },

  /** Whether a programme that says it is [kind] can be [e]. Guides write "Football" for the NFL and "Hockey" for the NHL too. */
  fits(kind: SportKind | null, e: SportEvent): boolean {
    const own = SportTile.kindOfEvent(e)
    if (kind === null || kind === own) return true
    if (own === SportKind.AMERICAN_FOOTBALL) return kind === SportKind.FOOTBALL
    if (own === SportKind.ICE_HOCKEY) return kind === SportKind.HOCKEY
    return false
  },

  look(kind: SportKind): [string, string] {
    return looks[kind.name] as [string, string]
  },

  /** [colour] as good as gone in the night blue of the app: the side that did not score. */
  faded(colour: string): string {
    const c = parseInt(colour.replace('#', ''), 16)
    const mix = (shift: number, night: number) => ('0' + Math.round(((c >> shift) & 0xff) * 0.35 + night * 0.65).toString(16)).slice(-2)
    return '#' + mix(16, 0x0a) + mix(8, 0x0a) + mix(0, 0x24)
  },

  /**
   * The two halves of a match tile, home and away: each club's own colour, dark enough for a white score on
   * top. White, grey and black clubs have no colour to show, and two red clubs would be one red tile: then
   * the club's second colour, and else a calm blue.
   */
  colours(home: Team | null, away: Team | null): [string, string] {
    const h = present([hsl(home?.color), hsl(home?.alternateColor)]).find(usable) ?? null
    const a = present([hsl(away?.color), hsl(away?.alternateColor)]).find((it) => usable(it) && (h === null || apart(h[0], it[0]) >= 0.07)) ?? null
    return [h === null ? '#2b3350' : hexOf(h[0], Math.min(h[1], 0.8), 0.27), a === null ? '#1f2540' : hexOf(a[0], Math.min(a[1], 0.8), 0.24)]
  },
}
