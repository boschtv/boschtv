import { count, maxByOrNull } from '../kit/collections'
import { ChannelCopies } from './ChannelCopies'
import { GuideGenre } from './GuideGenre'
import { KEnum, Regex, f32, maskHas, maskOr } from './Kt'

export type ChannelKindName = 'GENERAL' | 'SPORT' | 'FILMS' | 'SERIES' | 'KIDS' | 'DOCS' | 'NEWS' | 'MUSIC' | 'EVENTS'

/**
 * What a channel is, for the app's own channel categories: the provider's lists ("Nederland", "Nederland
 * Ultra", "Basis TV+") are packages and qualities, not something to browse by. [GENERAL] is a channel of
 * everything (NPO 1, RTL 4); the rest say what it mostly shows.
 */
export class ChannelKind extends KEnum<ChannelKindName> {
  static readonly entries: ChannelKind[] = []
  private constructor(name: ChannelKindName) {
    super(name, ChannelKind.entries.length)
    ChannelKind.entries.push(this)
  }
  static readonly GENERAL = new ChannelKind('GENERAL')
  static readonly SPORT = new ChannelKind('SPORT')
  static readonly FILMS = new ChannelKind('FILMS')
  static readonly SERIES = new ChannelKind('SERIES')
  static readonly KIDS = new ChannelKind('KIDS')
  static readonly DOCS = new ChannelKind('DOCS')
  static readonly NEWS = new ChannelKind('NEWS')
  static readonly MUSIC = new ChannelKind('MUSIC')
  static readonly EVENTS = new ChannelKind('EVENTS')
}

const marks = new Regex('\\p{Mn}+')
const notAlnum = new Regex('[^a-z0-9+]+')
const fold = (s: string): string => ' ' + notAlnum.replace(marks.replace(s.toLowerCase().normalize('NFD'), ''), ' ') + ' '

// Checked in this order: a "Disney Movies" channel is for kids, "Sky Sports News" is sport.
const byName: Array<[ChannelKind, Regex]> = [
  [ChannelKind.EVENTS, new Regex(' (ppv|pay per view|events?|event \\d+|live event) ')],
  [ChannelKind.KIDS, new Regex(' (kids?|nick\\w*|disney\\w*|cartoon\\w*|boomerang|baby ?tv|baby|duck ?tv|jim ?jam|junior|pebble|zappelin|kindernet|cbeebies|cbbc|kika|ketnet|jeugd|toon\\w*|pbs kids|minimax|super ?rtl) ')],
  [ChannelKind.SPORT, new Regex(' (\\w*sports?|espn\\w*|eurosport\\w*|dazn\\w*|f1|golf\\w*|motorsport\\w*|motors?|ufc|nba|nfl|nhl|tennis|bein|ziggo ?sport\\w*|arena ?sport\\w*|sportdigital|fight\\w*|racing|darts|voetbal|football|calcio|futbol|extreme) ')],
  [ChannelKind.NEWS, new Regex(' (news|nieuws|nos|cnn|al ?jazeera|euronews|bloomberg|cnbc|bnr|journaal|nachrichten|n ?tv|welt|france ?24|rtl ?z|sky ?tg24|haber\\w*|noticias|infos?|lci|bfm\\w*) ')],
  [ChannelKind.DOCS, new Regex(' (discovery\\w*|nat ?geo\\w*|national geographic\\w*|history\\w*|animal ?planet|investigation|id|docu\\w*|love nature|nature|science|curiosity\\w*|bbc earth|travel\\w*|crime|planet|wild\\w*|natuur) ')],
  [ChannelKind.MUSIC, new Regex(' (mtv ?(hits|live|music|classic|rocks|dance|base|club|[0-9]0s)|music|muziek|musik|xite|vh1|stingray|slam|538|tmf|qmusic|radio\\w*|fm|100 ?nl|top ?40|hits?) ')],
  [ChannelKind.FILMS, new Regex(' (films?|movies?|cinema\\w*|cine\\w*|hbo\\w*|tcm|amc|film ?1|paramount|mgm|kino\\w*|filmbox|sundance|true movies) ')],
  [ChannelKind.SERIES, new Regex(' (series?|comedy ?central|comedy|fox|tlc|e ?entertainment|entertainment|amusement|serien|dizi) ')],
]

/** The big Dutch channels in the order every Dutch TV numbers them. */
const dutch = ['npo1', 'npo2', 'npo3', 'rtl4', 'rtl5', 'sbs6', 'rtl7', 'veronica', 'net5', 'rtl8', 'sbs9']

/** "NL: NPO 1 HD", "BE | Eén": the name without the provider's country mark in front. */
const countryMark = new Regex('^\\s*[A-Za-z]{2,3}\\s*[:|\\-]\\s*')
const bare = (name: string): string => countryMark.replace(name, '')

export const ChannelKinds = {
  /** From the channel's own name ("Ziggo Sport 2", "Nick Jr", "Discovery"). Null: the name does not say. */
  fromName(name: string): ChannelKind | null {
    const f = fold(name)
    const hit = byName.find((it) => it[1].containsMatchIn(f))
    return hit ? hit[0] : null
  },

  /** From the name of a provider list it is in ("Jeugd", "Movies", "Natuur", "Sport TV+"). Null: a package or country. */
  fromGroup(group: string): ChannelKind | null {
    return ChannelKinds.fromName(group)
  },

  /**
   * From what the guide says it shows over the next day: [programmes] are the GuideGenre bits of each
   * programme. A clear majority decides; a mix (news, then a film, then a quiz) is [ChannelKind.GENERAL].
   * Null: too little in the guide to tell.
   */
  fromGuide(programmes: readonly number[]): ChannelKind | null {
    const known = programmes.filter((it) => it !== 0)
    if (known.length < 4) return null
    // A Float share, as in Kotlin: the close calls (3 of 5 against 0.6) fall the same way.
    const share = (mask: number): number => f32(count(known, (it) => maskHas(it, mask)) / known.length)
    if (share(GuideGenre.SPORT) >= f32(0.6)) return ChannelKind.SPORT
    if (share(maskOr(GuideGenre.KIDS, GuideGenre.ANIMATION)) >= f32(0.6)) return ChannelKind.KIDS
    if (share(maskOr(GuideGenre.NEWS, GuideGenre.TALK)) >= f32(0.6)) return ChannelKind.NEWS
    if (share(GuideGenre.FILM) >= f32(0.5)) return ChannelKind.FILMS
    if (share(maskOr(maskOr(GuideGenre.DOCUMENTARY, GuideGenre.NATURE), GuideGenre.HISTORY)) >= f32(0.6)) return ChannelKind.DOCS
    if (share(GuideGenre.MUSIC) >= f32(0.6)) return ChannelKind.MUSIC
    if (share(maskOr(maskOr(maskOr(GuideGenre.SERIES, GuideGenre.SOAP), GuideGenre.COMEDY), GuideGenre.REALITY)) >= f32(0.7)) return ChannelKind.SERIES
    return ChannelKind.GENERAL
  },

  /**
   * The one kind of a channel: its name first (it rarely lies), then the guide, then the provider's lists
   * it is in; a channel that says nothing is [ChannelKind.GENERAL]. An event channel stays one even when
   * its list is called "Sport".
   */
  of(name: string, groups: readonly string[], guide: readonly number[]): ChannelKind {
    // The channels every TV box lists first (NPO 1, RTL 4 ...) are the ordinary TV channels, whatever
    // their guide is full of today (NPO 1: mostly news, NPO 2: mostly documentaries).
    if (ChannelKinds.isMain(name)) return ChannelKind.GENERAL
    const fromNameKind = ChannelKinds.fromName(name)
    if (fromNameKind !== null) return fromNameKind
    const fromLists: ChannelKind[] = []
    for (const g of groups) {
      const k = ChannelKinds.fromGroup(g)
      if (k !== null) fromLists.push(k)
    }
    if (fromLists.indexOf(ChannelKind.EVENTS) >= 0) return ChannelKind.EVENTS
    const fromGuideKind = ChannelKinds.fromGuide(guide)
    if (fromGuideKind !== null && fromGuideKind !== ChannelKind.GENERAL) return fromGuideKind
    // groupingBy { it }.eachCount() keeps the kinds in the order they first appear; the first of the most wins.
    const counts = new Map<ChannelKind, number>()
    for (const k of fromLists) counts.set(k, (counts.get(k) ?? 0) + 1)
    const entries: Array<[ChannelKind, number]> = []
    counts.forEach((n, k) => entries.push([k, n]))
    const best = maxByOrNull(entries, (e) => e[1])
    return best ? best[0] : ChannelKind.GENERAL
  },

  /** One of the main Dutch channels (NPO 1 ... SBS9). */
  isMain(name: string): boolean {
    return dutch.indexOf(ChannelCopies.key(bare(name))) >= 0
  },

  /** 1 for NPO 1, 4 for RTL 4 ... null for any other channel. */
  dutchNumber(name: string): number | null {
    const i = dutch.indexOf(ChannelCopies.key(bare(name)))
    return i >= 0 ? i + 1 : null
  },
}
