import { Regex, isBlank, trim } from '../../core/Kt'
import { distinctBy } from '../../kit/collections'

const marks = new Regex('\\p{Mn}+')
const nonAlnum = new Regex('[^a-z0-9]+')

// Letters that are not an accent on a plain letter, so NFD leaves them alone ("Bodø", "Kraków").
const special: { [c: string]: string } = { 'ø': 'o', 'æ': 'ae', 'œ': 'oe', 'ß': 'ss', 'ł': 'l', 'đ': 'd', 'ı': 'i', 'þ': 'th', 'ð': 'd' }

/** Names guides use that ESPN doesn't, by ESPN's folded name. */
const known: { [folded: string]: string[] } = {
  'internazionale': ['Inter', 'Inter Milan', 'Inter Milano'],
  'atletico madrid': ['Atletico de Madrid', 'Atleti'],
  'bayern munich': ['Bayern Munchen', 'Bayern München', 'Bayern'],
  'paris saint germain': ['PSG', 'Paris SG'],
  'manchester united': ['Man Utd', 'Man United'],
  'manchester city': ['Man City'],
  'tottenham hotspur': ['Spurs', 'Tottenham'],
  'wolverhampton wanderers': ['Wolves'],
  'red star belgrade': ['Crvena Zvezda', 'Crvena zvezda Beograd'],
  'f c kobenhavn': ['FC Copenhagen', 'Copenhagen', 'FC København'],
  'sporting cp': ['Sporting Lisbon', 'Sporting Lissabon', 'Sporting Portugal'],
  'borussia monchengladbach': ['Gladbach', 'Mönchengladbach'],
  'ajax amsterdam': ['Ajax'],
  'psv eindhoven': ['PSV'],
  'az alkmaar': ['AZ'],
  'nec nijmegen': ['NEC', 'N.E.C.'],
  'sint truidense': ['STVV', 'Sint-Truiden'],
  'agf': ['Aarhus GF', 'AGF Aarhus', 'Aarhus'],
  'union st gilloise': ['Union SG', 'Union Saint-Gilloise', 'Union Sint-Gillis'],
  'napoli': ['SSC Napoli'],
  'juventus': ['Juve'],
  'olympiacos': ['Olympiakos'],
  'fenerbahce': ['Fenerbahçe'],
  'galatasaray': ['Galatasaray SK'],
  'besiktas': ['Beşiktaş'],
  'shakhtar donetsk': ['Shakhtar', 'Sjachtar Donetsk'],
  'netherlands': ['Nederland', 'Holland', 'Oranje', 'Niederlande', 'Pays-Bas', 'Paesi Bassi', 'Países Bajos'],
  'belgium': ['België', 'Belgique', 'Belgien'],
  'germany': ['Duitsland', 'Deutschland', 'Allemagne'],
  'england': ['Engeland', 'Angleterre'],
  'spain': ['Spanje', 'España', 'Spanien', 'Espagne'],
  'france': ['Frankrijk', 'Frankreich'],
  'italy': ['Italië', 'Italia', 'Italien'],
  'portugal': ['Portugal'],
}

/** Club names as guides write them: folded for comparing, and the other names a club goes by. */
export const Names = {
  /** Lower case, no accents, only letters and digits separated by single spaces: "Bodø/Glimt" -> "bodo glimt". */
  fold(s: string): string {
    const lower = s.toLowerCase()
    let plain = ''
    for (let i = 0; i < lower.length; i++) {
      const c = lower.charAt(i)
      plain += Object.prototype.hasOwnProperty.call(special, c) ? special[c] : c
    }
    return trim(nonAlnum.replace(marks.replace(plain.normalize('NFD'), ''), ' '))
  },

  /** Words that say what kind of club it is rather than which one. */
  clubWords: new Set([
    'fc', 'cf', 'afc', 'sc', 'ac', 'as', 'ss', 'ssc', 'us', 'rc', 'rcd', 'cd', 'ud', 'sd', 'sv', 'fk', 'nk', 'sk', 'bk', 'if', 'ik',
    'kv', 'krc', 'vfb', 'vfl', 'tsg', 'rb', 'club', 'de', 'del', 'la', 'le', 'the', 'of', '1', '04', '05', '07', '1899', '1909',
  ]),

  /** Words several clubs share: on their own they don't say which club ("Real", "United", "Borussia"). */
  commonWords: new Set([
    'real', 'city', 'united', 'town', 'sporting', 'sport', 'borussia', 'athletic', 'atletico', 'olympique', 'olympic',
    'racing', 'dynamo', 'dinamo', 'red', 'star', 'young', 'boys', 'union', 'saint', 'inter', 'internacional', 'deportivo',
    'sociedad', 'nacional', 'rapid', 'stade', 'jong', 'rovers', 'wanderers', 'albion', 'county', 'calcio', 'milan',
    'hotspur', 'national', 'royal', 'standard', 'eagles', 'lions', 'academy', 'women', 'reserves', 'under',
  ]),

  /** Every name of a club worth looking for in a guide: ESPN's names plus the known nicknames, once each. */
  aliases(...espn: Array<string | null | undefined>): string[] {
    const names = espn.filter((s): s is string => s !== null && s !== undefined && !isBlank(s))
    const extra: string[] = []
    names.forEach((n) => {
      const f = Names.fold(n)
      if (Object.prototype.hasOwnProperty.call(known, f)) extra.push(...known[f]!)
    })
    return distinctBy(names.concat(extra), Names.fold)
  },
}
