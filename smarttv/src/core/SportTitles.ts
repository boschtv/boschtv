import { equalsIgnoreCase } from '../kit/strings'
import { GuideGenre } from './GuideGenre'
import { BE, BS, Regex, isBlank, isLetter, maskHas, trim, trimEndChars } from './Kt'

// Two sides around a spaced dash or "vs": "AZ - SK Sturm Graz", "Sinner – Alcaraz", "Ajax vs PSV".
const sides = new Regex('^\\s*(.{2,45}?)\\s+(?:-|–|—|vs\\.?|v)\\s+(.{2,45}?)\\s*$', true)
// "... de wedstrijd X - Y, gespeeld ...": the match named in a description, up to a comma, a sentence end or "(".
const inText = new Regex(
  `${BS}(?:wedstrijd|duel|match|spiel|partido|partita|partida|maçı?|kamp)\\s+(?:tussen\\s+|between\\s+|zwischen\\s+)?(.{2,45}?\\s+(?:-|–|—|vs\\.?|tegen|against|gegen)\\s+.{2,45}?)(?=,\\s|\\.\\s|[.,]?$|\\s\\(|\\s+(?:gespeeld|played|gespielt|in de|in het|uit de|in the|op |on |am |im ))`,
  true,
)
const against = new Regex('\\s+(?:tegen|against|gegen)\\s+', true)

// Sports played by two sides, by the title or the guide's categories. A biathlon or a cross race has a
// dash under its title too ("Ruddervoorde - Mannen"), but that is a place and a race, not two sides.
const twoSides = new Regex(`${BS}(voetbal|football|soccer|fussball|futbol|league|liga|divisie|eredivisie|serie a|ligue|bundesliga|premiership|championship|cup|beker|pokal|coppa|copa|nfl|nba|nhl|mlb|ncaa|wsl|mls|basketbal|basketball|ijshockey|ice hockey|hockey|handbal|handball|rugby|volleybal|volleyball|tennis|atp|wta|darts|snooker|wk|ek|world cup)${BE}`)

const notAMatch = new Regex(`${BS}(specials?|show|magazine?|docu\\w*|documentaire|documentary|dokumentation|stories|verhalen|podcast|talkshow|sporttalkshow|quiz)${BE}`)

const marks = new Regex('\\p{M}+')
const fold = (s: string): string => marks.replace(s.toLowerCase().normalize('NFD'), '')

const notNames = ['deel', 'part', 'teil', 'partie', 'parte', 'ronde', 'round', 'runde', 'dag', 'day', 'etappe', 'stage', 'game', 'set', 'leg']
const raceWords = ['mannen', 'vrouwen', 'heren', 'dames', 'men', 'women', 'herren', 'damen', 'hommes', 'femmes', 'jongens', 'meisjes', 'junioren', 'sprint', 'teamsprint', 'afdaling', 'slalom', 'achtervolging', 'pursuit']

function isMatch(s: string): boolean {
  const m = sides.matchEntire(s)
  if (m === null) return false
  // Both sides a name, not a round or a part ("Ronde 3 - deel 2", "1 - 0"), a race ("Davos - Mannen") or a
  // series of its own ("All Access - World Cup Glory!").
  return m.groupValues.slice(1).every((side) => {
    const words = fold(side).split(' ').filter((w) => w.length > 0)
    const noLetter = !side.split('').some(isLetter)
    return !(noLetter || (words.length > 0 && notNames.indexOf(words[0] as string) >= 0) || words.some((w) => raceWords.indexOf(w) >= 0) || fold(side).indexOf('all access') === 0)
  })
}

/**
 * Sport guides title every match with its competition ("UEFA Europa League") and put the match itself in
 * the subtitle ("FC Ararat-Armenia - N.E.C"), or, in a provider's guide without subtitles, only in the
 * description ("Verslag van de wedstrijd AZ - SK Sturm Graz, gespeeld in ..."). A match is stored with the
 * two sides as its title and the competition as its subtitle, so every screen shows which match it is.
 */
export const SportTitles = {
  /** [title] and [subtitle] to store: the match and its competition for a match, as they were for anything else. */
  of(title: string, subtitle: string | null, genres: number, description: string | null = null, categories: string | null = null): [string, string | null] {
    if (!maskHas(genres, GuideGenre.SPORT)) return [title, subtitle]
    if (!twoSides.containsMatchIn(fold(title + ' ' + (categories ?? '')))) return [title, subtitle]
    // A magazine or a documentary series has episode titles with a dash ("Bayern Unleashed - Records In Red").
    if (notAMatch.containsMatchIn(fold(title + ' ' + (categories ?? '')))) return [title, subtitle]
    if (!isBlank(subtitle)) {
      const sub = subtitle as string
      if (equalsIgnoreCase(trim(sub), trim(title))) return [title, subtitle]
      return isMatch(sub) ? [trim(sub), trim(title)] : [title, subtitle]
    }
    // No subtitle: the match as the description names it. Not when the title already is a match.
    if (isBlank(description) || isMatch(title)) return [title, subtitle]
    const found = inText.find(description as string)
    if (found === null) return [title, subtitle]
    const named = against.replace(trimEndChars(trim(found.groupValues[1] as string), '.'), ' - ')
    return isMatch(named) ? [named, trim(title)] : [title, subtitle]
  },
}
