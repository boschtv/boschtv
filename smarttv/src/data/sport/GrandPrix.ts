import { trim } from '../../core/Kt'
import { Names } from './Names'

const places: string[][] = [
  'bahrain|bahrein|barein|sakhir', // Bahrain
  'saudi|saoedi|saoudite|saudita|suudi|jeddah|djeddah', // Saudi Arabia
  'australia|australian|australie|australien|avustralya|melbourne', // Australia
  'japan|japanese|japon|giappone|japao|japonya|suzuka', // Japan
  'china|chinese|chine|cina|cin|shanghai', // China
  'miami', // Miami
  'emilia romagna|emilia romana|emilie romagne|imola', // Emilia-Romagna
  'monaco|monte carlo', // Monaco
  'barcelona|barcelone|barcellona|catalunya|cataluna|catalogne|catalogna', // Barcelona
  'spain|spanish|spanje|spanien|espana|espagne|spagna|espanha|ispanya|madrid|madring', // Spain
  'canada|canadian|kanada|montreal', // Canada
  'austria|austrian|oostenrijk|osterreich|autriche|avusturya|spielberg', // Austria
  'great britain|british|groot brittannie|grossbritannien|grande bretagne|gran bretagna|gran bretana|gra bretanha|buyuk britanya|silverstone', // Great Britain
  'belgium|belgian|belgie|belgien|belgique|belgio|belgica|belcika|spa francorchamps', // Belgium
  'hungary|hungarian|hongarije|ungarn|hongrie|ungheria|hungria|macaristan|hungaroring|budapest', // Hungary
  'netherlands|dutch|nederland|niederlande|pays bas|paesi bassi|paises bajos|paises baixos|olanda|holanda|holland|hollande|hollanda|zandvoort', // Netherlands
  'italy|italian|italie|italien|italia|italya|monza', // Italy
  'azerbaijan|azerbeidzjan|aserbaidschan|azerbaidjan|azerbaigian|azerbaiyan|azerbaijao|azerbaycan|baku', // Azerbaijan
  'singapore|singapur|singapour|singapura|marina bay', // Singapore
  'united states|verenigde staten|usa|vereinigte staaten|etats unis|stati uniti|estados unidos|abd|austin', // United States
  'mexico|mexican|mexiko|mexique|messico|meksika', // Mexico
  'brazil|brazilian|brazilie|brasilien|bresil|brasile|brasil|brezilya|sao paulo|san paolo|interlagos', // Brazil
  'las vegas', // Las Vegas
  'qatar|katar|catar|lusail', // Qatar
  'abu dhabi|abu dabi|yas marina', // Abu Dhabi
  'portugal|portuguese|portogallo|portekiz|portimao', // Portugal
  'turkey|turkish|turkije|turkei|turquie|turchia|turquia|turkiye|istanbul', // Turkey
].map((it) => it.split('|'))

/** The places [text] (folded, a space at both ends) names, by their number here. An airline that paid for the race is not one. */
function named(text: string): number[] {
  const out: number[] = []
  const t = text.replace(' qatar airways ', ' ')
  places.forEach((names, i) => { if (names.some((it) => t.indexOf(' ' + it + ' ') >= 0)) out.push(i) })
  return out
}

/**
 * The Grands Prix as the guides of the countries the app knows write them, folded: "Großbritannien",
 * "Países Bajos", "Olanda". A weekend's guide is full of the season's older races, and the place is all that
 * tells "GP Canada: Gara" from the race that is on now.
 */
export const GrandPrix = {
  /**
   * Whether [text] (folded, a space at both ends) is about [grandPrix]: true when it names its place, false when
   * it names only others, null when it names none.
   */
  isIn(grandPrix: string, text: string): boolean | null {
    const own = ' ' + Names.fold(grandPrix) + ' '
    const said = named(text)
    const known = named(own)
    // One not in the list: its own words then ("Rwanda Grand Prix").
    if (known.length === 0) {
      const words = trim(own.replace(' grand prix ', ' '))
      return words.length > 0 && text.indexOf(' ' + words + ' ') >= 0 ? true : said.length === 0 ? null : false
    }
    return said.length === 0 ? null : said.some((it) => known.indexOf(it) >= 0)
  },
}
