import { Regex, isBlank, trim } from '../../core/Kt'
import { distinctBy } from '../../kit/collections'

const marks = new Regex('\\p{Mn}+')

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
  // National teams, in the languages of the guides.
  'netherlands': ['Nederland', 'Holland', 'Oranje', 'Niederlande', 'Pays-Bas', 'Paesi Bassi', 'Olanda', 'Países Bajos', 'Países Baixos', 'Holanda', 'Hollanda'],
  'belgium': ['België', 'Belgique', 'Belgien', 'Belgio', 'Bélgica', 'Belçika'],
  'germany': ['Duitsland', 'Deutschland', 'Allemagne', 'Germania', 'Alemania', 'Alemanha', 'Almanya'],
  'england': ['Engeland', 'Angleterre', 'Inghilterra', 'Inglaterra', 'İngiltere'],
  'spain': ['Spanje', 'España', 'Spanien', 'Espagne', 'Spagna', 'Espanha', 'İspanya'],
  'france': ['Frankrijk', 'Frankreich', 'Francia', 'França', 'Fransa'],
  'italy': ['Italië', 'Italia', 'Italien', 'İtalya'],
  'portugal': ['Portogallo', 'Portekiz'],
  'croatia': ['Kroatië', 'Kroatien', 'Croatie', 'Croazia', 'Croacia', 'Croácia', 'Hırvatistan'],
  'denmark': ['Denemarken', 'Dänemark', 'Danemark', 'Danimarca', 'Dinamarca', 'Danimarka'],
  'norway': ['Noorwegen', 'Norwegen', 'Norvège', 'Norvegia', 'Noruega', 'Norveç'],
  'sweden': ['Zweden', 'Schweden', 'Suède', 'Svezia', 'Suecia', 'Suécia', 'İsveç'],
  'switzerland': ['Zwitserland', 'Schweiz', 'Suisse', 'Svizzera', 'Suiza', 'Suíça', 'İsviçre'],
  'austria': ['Oostenrijk', 'Österreich', 'Autriche', 'Áustria', 'Avusturya'],
  'poland': ['Polen', 'Pologne', 'Polonia', 'Polónia', 'Polonya'],
  'scotland': ['Schotland', 'Schottland', 'Écosse', 'Scozia', 'Escocia', 'Escócia', 'İskoçya'],
  'wales': ['Pays de Galles', 'Galles', 'Gales', 'Galler'],
  'ireland': ['Ierland', 'Irland', 'Irlande', 'Irlanda', 'İrlanda'],
  'republic of ireland': ['Ireland', 'Ierland', 'Irland', 'Irlande', 'Irlanda', 'İrlanda'],
  'turkiye': ['Turkey', 'Turkije', 'Türkei', 'Turquie', 'Turchia', 'Turquía', 'Turquia'],
  'greece': ['Griekenland', 'Griechenland', 'Grèce', 'Grecia', 'Grécia', 'Yunanistan'],
  'czechia': ['Tsjechië', 'Tschechien', 'Tchéquie', 'Cechia', 'Chequia', 'Chéquia', 'Çekya'],
  'hungary': ['Hongarije', 'Ungarn', 'Hongrie', 'Ungheria', 'Hungría', 'Hungria', 'Macaristan'],
  'serbia': ['Servië', 'Serbien', 'Serbie', 'Sérvia', 'Sırbistan'],
  'ukraine': ['Oekraïne', 'Ucraina', 'Ucrania', 'Ucrânia', 'Ukrayna'],
  'romania': ['Roemenië', 'Rumänien', 'Roumanie', 'Rumania', 'Roménia', 'Romanya'],
  'morocco': ['Marokko', 'Maroc', 'Marocco', 'Marruecos', 'Marrocos', 'Fas'],
  'brazil': ['Brazilië', 'Brasilien', 'Brésil', 'Brasile', 'Brasil', 'Brezilya'],
  'argentina': ['Argentinië', 'Argentinien', 'Argentine', 'Arjantin'],
  'united states': ['Verenigde Staten', 'Vereinigte Staaten', 'USA', 'États-Unis', 'Stati Uniti', 'Estados Unidos', 'ABD'],
  'mexico': ['Mexiko', 'Mexique', 'Messico', 'México', 'Meksika'],
  'japan': ['Japon', 'Giappone', 'Japón', 'Japão', 'Japonya'],
  'south korea': ['Zuid-Korea', 'Südkorea', 'Corée du Sud', 'Corea del Sud', 'Corea del Sur', 'Coreia do Sul', 'Güney Kore'],
}

/** Club names as guides write them: folded for comparing, and the other names a club goes by. */
export const Names = {
  /** Lower case, no accents, only letters and digits separated by single spaces: "Bodø/Glimt" -> "bodo glimt". */
  fold(s: string): string {
    const lower = s.toLowerCase()
    const plain = lower.replace(/[øæœßłđıþð]/g, (c) => special[c]!)
    // Most titles have no accents, and looking for them is slow: a guide has tens of thousands.
    const bare = /^[\x00-\x7f]*$/.test(plain) ? plain : marks.replace(plain.normalize('NFD'), '')
    return trim(bare.replace(/[^a-z0-9]+/g, ' '))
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
