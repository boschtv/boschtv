import { BE, BS, Regex, bit, maskHas, maskOr } from './Kt'

// Before [words], which uses it while being made.
const marks = new Regex('\\p{Mn}+')

const fold = (s: string): string => marks.replace(s.toLowerCase().normalize('NFD'), '')

const newsTitle = new Regex(`${BS}(journaal|nieuws|news|nachrichten|tagesschau|haberler|telediario)${BE}`)
const sportTitle = new Regex(`${BS}(voetbal|football|fussball|futbol|champions league|europa league|conference league|nations league|eredivisie|eerste divisie|keuken kampioen|knvb beker|jupiler|pro league|premier league|championship|fa cup|carabao cup|efl|bundesliga|dfb pokal|la ?liga|copa del rey|serie a|coppa italia|ligue 1|super lig|world cup|wk voetbal|ek voetbal|formule 1|formula 1|grand prix|motogp|darts|tennis|atp|wta|nba|nfl|nhl)${BE}`)
const matchUp = new Regex('\\S\\s+[-–]\\s+\\S')

/**
 * What a programme in the TV guide is, from the guide's own category words ("Komedie", "Dramaseries",
 * "Voetbal", "Kids & Family") and, where those say nothing, its title. One bit per kind, so a comedy film
 * is FILM and COMEDY at once and the Live TV page can ask for "films tonight" or "comedy tomorrow".
 */
const FILM = bit(0)
const SERIES = bit(1)
const NEWS = bit(2)
const SPORT = bit(3)
const KIDS = bit(4)
const DOCUMENTARY = bit(5)
const COMEDY = bit(6)
const DRAMA = bit(7)
const CRIME = bit(8)
const ACTION = bit(9)
const ROMANCE = bit(10)
const HORROR = bit(11)
const FANTASY = bit(12)
const REALITY = bit(13)
const ENTERTAINMENT = bit(14)
const MUSIC = bit(15)
const NATURE = bit(16)
const LIFESTYLE = bit(17)
const TALK = bit(18)
const FOOTBALL = bit(19)
const MOTORSPORT = bit(20)
const ANIMATION = bit(21)
const ADULT = bit(22)
const SOAP = bit(23)
const HISTORY = bit(24)

/** Words in many languages, folded (lower case, no accents), each matched as the start of a word. */
const words: Array<[string, number]> = ([
  // Films
  ['film', FILM], ['movie', FILM], ['speelfilm', FILM], ['spielfilm', FILM], ['pelicula', FILM], ['cinema', FILM], ['sinema', FILM],
  ['telefilm', FILM], ['tv-film', FILM], ['tv film', FILM],
  // Series
  ['serie', SERIES], ['series', SERIES], ['dramaserie', maskOr(SERIES, DRAMA)], ['sitcom', maskOr(SERIES, COMEDY)], ['miniserie', SERIES],
  ['dizi', SERIES], ['soap', maskOr(SERIES, SOAP)], ['telenovela', maskOr(SERIES, SOAP)], ['anthology', SERIES], ['bloemlezing', SERIES],
  // News and current affairs
  ['nieuws', NEWS], ['news', NEWS], ['nachrichten', NEWS], ['journal', NEWS], ['noticias', NEWS], ['haber', NEWS], ['actualite', NEWS],
  ['weer', NEWS], ['weather', NEWS], ['wetter', NEWS], ['politiek', NEWS], ['politic', NEWS], ['business & financ', NEWS],
  // Sport
  ['sport', SPORT], ['deportes', SPORT], ['spor', SPORT], ['voetbal', maskOr(SPORT, FOOTBALL)], ['football', maskOr(SPORT, FOOTBALL)],
  ['soccer', maskOr(SPORT, FOOTBALL)], ['fussball', maskOr(SPORT, FOOTBALL)], ['futbol', maskOr(SPORT, FOOTBALL)], ['futbal', maskOr(SPORT, FOOTBALL)],
  ['motorsport', maskOr(SPORT, MOTORSPORT)], ['formule 1', maskOr(SPORT, MOTORSPORT)], ['formula 1', maskOr(SPORT, MOTORSPORT)], ['motorsport', maskOr(SPORT, MOTORSPORT)],
  ['tennis', SPORT], ['golf', SPORT], ['darts', SPORT], ['wielren', SPORT], ['cycling', SPORT], ['schaats', SPORT], ['basketbal', SPORT],
  ['ijshockey', SPORT], ['hockey', SPORT], ['snooker', SPORT], ['rugby', SPORT], ['american football', SPORT], ['paardensport', SPORT],
  ['multisport', SPORT], ['atletiek', SPORT], ['athletics', SPORT], ['boxing', SPORT], ['boksen', SPORT], ['biathlon', SPORT], ['ski', SPORT],
  // Children
  ['kinder', KIDS], ['kids', KIDS], ['children', KIDS], ['kinderen', KIDS], ['jeugd', KIDS], ['enfant', KIDS], ['infantil', KIDS],
  ['cocuk', KIDS], ['familie', KIDS], ['family', KIDS],
  ['animat', ANIMATION], ['cartoon', maskOr(ANIMATION, KIDS)], ['anime', ANIMATION], ['tekenfilm', maskOr(ANIMATION, KIDS)], ['zeichentrick', maskOr(ANIMATION, KIDS)],
  // Documentary and knowledge
  ['documentair', DOCUMENTARY], ['documentar', DOCUMENTARY], ['dokumentar', DOCUMENTARY], ['docu', DOCUMENTARY], ['belgesel', DOCUMENTARY],
  ['wetenschap', DOCUMENTARY], ['science', DOCUMENTARY], ['educatie', DOCUMENTARY], ['education', DOCUMENTARY], ['technolog', DOCUMENTARY],
  ['geschiedenis', maskOr(DOCUMENTARY, HISTORY)], ['history', maskOr(DOCUMENTARY, HISTORY)], ['historisch', HISTORY], ['historical', HISTORY], ['biografie', DOCUMENTARY], ['biograph', DOCUMENTARY],
  ['natuur', maskOr(NATURE, DOCUMENTARY)], ['nature', maskOr(NATURE, DOCUMENTARY)], ['dieren', NATURE], ['animals', NATURE], ['wildlife', NATURE], ['outdoor', NATURE],
  // Moods
  ['komedie', COMEDY], ['comedy', COMEDY], ['komodie', COMEDY], ['comedie', COMEDY], ['humor', COMEDY], ['comedia', COMEDY], ['romantische komedie', maskOr(COMEDY, ROMANCE)],
  ['drama', DRAMA], ['docudrama', maskOr(DRAMA, DOCUMENTARY)],
  ['misdaad', CRIME], ['crime', CRIME], ['krimi', CRIME], ['detective', CRIME], ['policier', CRIME], ['thriller', CRIME], ['mysterie', CRIME], ['mystery', CRIME], ['recht', CRIME],
  ['actie', ACTION], ['action', ACTION], ['avontuur', ACTION], ['adventure', ACTION], ['abenteuer', ACTION], ['western', ACTION], ['oorlog', ACTION], ['war', ACTION],
  ['romantiek', ROMANCE], ['romance', ROMANCE], ['romantic', ROMANCE], ['liefde', ROMANCE],
  ['horror', HORROR], ['griezel', HORROR], ['paranormaal', HORROR], ['paranormal', HORROR],
  ['fantasy', FANTASY], ['sciencefiction', FANTASY], ['science fiction', FANTASY], ['sci-fi', FANTASY], ['scifi', FANTASY],
  // Shows
  ['reality', REALITY], ['docusoap', REALITY], ['realityshow', REALITY],
  ['entertainment', ENTERTAINMENT], ['amusement', ENTERTAINMENT], ['show', ENTERTAINMENT], ['spelshow', ENTERTAINMENT], ['game show', ENTERTAINMENT],
  ['quiz', ENTERTAINMENT], ['variete', ENTERTAINMENT], ['variety', ENTERTAINMENT], ['veiling', ENTERTAINMENT],
  ['talkshow', TALK], ['talk show', TALK], ['interview', TALK], ['sporttalkshow', maskOr(TALK, SPORT)],
  ['muziek', MUSIC], ['music', MUSIC], ['musik', MUSIC], ['musique', MUSIC], ['musica', MUSIC], ['concert', MUSIC], ['dans', MUSIC], ['dance', MUSIC],
  ['culinair', LIFESTYLE], ['cooking', LIFESTYLE], ['koken', LIFESTYLE], ['food', LIFESTYLE], ['reizen', LIFESTYLE], ['travel', LIFESTYLE],
  ['home & garden', LIFESTYLE], ['wonen', LIFESTYLE], ['tuin', LIFESTYLE], ['doe-het-zelf', LIFESTYLE], ['bouwen', LIFESTYLE], ['mode', LIFESTYLE],
  ['fashion', LIFESTYLE], ['lifestyle', LIFESTYLE], ['gezondheid', LIFESTYLE], ['health', LIFESTYLE], ['auto', LIFESTYLE], ['shoppen', LIFESTYLE], ['shopping', LIFESTYLE],
  // Not for the rows
  ['erotiek', ADULT], ['erotisch', ADULT], ['erotic', ADULT], ['erotik', ADULT], ['adult', ADULT], ['xxx', ADULT], ['porn', ADULT],
] as Array<[string, number]>).map(([w, bits]) => [fold(w), bits] as [string, number])

export const GuideGenre = {
  FILM, SERIES, NEWS, SPORT, KIDS, DOCUMENTARY, COMEDY, DRAMA, CRIME, ACTION, ROMANCE, HORROR, FANTASY, REALITY,
  ENTERTAINMENT, MUSIC, NATURE, LIFESTYLE, TALK, FOOTBALL, MOTORSPORT, ANIMATION, ADULT, SOAP, HISTORY,

  /** The bits for a programme with these category words ("Komedie|Film") and this title. */
  of(categories: readonly string[], title: string | null = null, subtitle: string | null = null): number {
    let bits = 0
    for (const c of categories) {
      const f = ' ' + fold(c) + ' '
      for (const [w, b] of words) {
        if (f.indexOf(' ' + w) >= 0 || f.indexOf('-' + w) >= 0 || f.indexOf('/' + w) >= 0) bits = maskOr(bits, b)
      }
    }
    // A guide without categories (most providers): the title itself sometimes says it.
    if (bits === 0 && title !== null) {
      const t = ' ' + fold(title) + ' '
      if (newsTitle.containsMatchIn(t)) bits = maskOr(bits, NEWS)
      if (sportTitle.containsMatchIn(t)) bits = maskOr(bits, SPORT)
    }
    // "UEFA Champions League" with "Arsenal - Real Madrid" under it: a football match.
    if (maskHas(bits, SPORT) && subtitle !== null && matchUp.containsMatchIn(subtitle)) bits = maskOr(bits, FOOTBALL)
    return bits
  },

  /** Whether any of [mask] is in [bits]. */
  any(bits: number, mask: number): boolean {
    return maskHas(bits, mask)
  },
}
