// Port of SportTitlesTest.kt.
import { describe, expect, it } from 'vitest'
import { GuideGenre } from './GuideGenre'
import { maskOr } from './Kt'
import { SportTitles } from './SportTitles'

const sport = maskOr(GuideGenre.SPORT, GuideGenre.FOOTBALL)

describe('SportTitlesTest', () => {
  it('a match is titled by its clubs', () => {
    expect(SportTitles.of('UEFA Europa League', 'FC Ararat-Armenia - N.E.C', sport)).toEqual(['FC Ararat-Armenia - N.E.C', 'UEFA Europa League'])
    expect(SportTitles.of('UEFA Europa League', 'AZ - SK Sturm Graz', sport)).toEqual(['AZ - SK Sturm Graz', 'UEFA Europa League'])
    expect(SportTitles.of('ATP Finals', 'Sinner – Alcaraz', GuideGenre.SPORT)).toEqual(['Sinner – Alcaraz', 'ATP Finals'])
  })

  it('anything else keeps its title', () => {
    expect(SportTitles.of('Studio Sport', null, sport)).toEqual(['Studio Sport', null])
    expect(SportTitles.of('Tour de France', 'Etappe 3 - Deel 2', GuideGenre.SPORT)).toEqual(['Tour de France', 'Etappe 3 - Deel 2'])
    expect(SportTitles.of('Eredivisie', '1 - 0', sport)).toEqual(['Eredivisie', '1 - 0'])
    expect(SportTitles.of('Wie is de Mol?', 'Amsterdam - Parijs', 0)).toEqual(['Wie is de Mol?', 'Amsterdam - Parijs'])
  })

  it("the provider's guide names the match only in the description", () => {
    const europa = GuideGenre.of([], 'UEFA Europa League')
    expect(SportTitles.of('UEFA Europa League', null, europa, 'Verslag van de wedstrijd AZ - SK Sturm Graz, gespeeld in de competitiefase van de UEFA Europa League.')).toEqual(['AZ - SK Sturm Graz', 'UEFA Europa League'])
    expect(SportTitles.of('UEFA Europa League', null, europa, 'Verslag van de wedstrijd FC Ararat-Armenia - N.E.C., gespeeld in de competitiefase van de UEFA Europa League.')).toEqual(['FC Ararat-Armenia - N.E.C', 'UEFA Europa League'])
    const conference = GuideGenre.of([], 'UEFA Conference League')
    expect(SportTitles.of('UEFA Conference League', null, conference, 'Verslag van de wedstrijd Aarhus GF - FC Twente, gespeeld in de competitiefase van de UEFA Conference League.')).toEqual(['Aarhus GF - FC Twente', 'UEFA Conference League'])
    expect(SportTitles.of('Eredivisie', null, GuideGenre.SPORT, 'Live de wedstrijd tussen Ajax tegen PSV in de Johan Cruijff ArenA.')).toEqual(['Ajax - PSV', 'Eredivisie'])
  })

  it('a summary or a studio keeps its title', () => {
    const genres = GuideGenre.of([], 'UEFA Champions League Hoogtepunten')
    expect(SportTitles.of('UEFA Champions League Hoogtepunten', null, genres, 'Hoogtepunten van de wedstrijden gespeeld in de UEFA Champions League.')).toEqual(['UEFA Champions League Hoogtepunten', null])
    expect(SportTitles.of('Studio Sport', null, GuideGenre.SPORT, 'Met alle wedstrijden van de dag.')).toEqual(['Studio Sport', null])
  })

  it('a dash under a race, a show or a documentary is not a match', () => {
    const of = (t: string, s: string, cats: string): [string, string | null] => SportTitles.of(t, s, GuideGenre.of(cats.split(','), t, s), null, cats.split(',').join(' '))
    expect(of('Superprestige Veldrijden', 'Ruddervoorde - Mannen', 'Sport,Wielrennen')).toEqual(['Superprestige Veldrijden', 'Ruddervoorde - Mannen'])
    expect(of('FIS Wereldbeker Langlaufen', 'Davos - Mannen en Vrouwen Teamsprint Vrije Stijl', 'Sport,Wintersport')).toEqual(['FIS Wereldbeker Langlaufen', 'Davos - Mannen en Vrouwen Teamsprint Vrije Stijl'])
    expect(of('The Darts Show', 'All Access - World Cup Glory!', 'Sport,Darts')).toEqual(['The Darts Show', 'All Access - World Cup Glory!'])
    expect(of('De sterkste man', 'Finland - Iceman (2026)', 'Sport,Krachtsport')).toEqual(['De sterkste man', 'Finland - Iceman (2026)'])
    expect(of('Bundesliga Specials', 'Bayern Unleashed - Records In Red', 'Sport,Voetbal')).toEqual(['Bundesliga Specials', 'Bayern Unleashed - Records In Red'])
    expect(of('ESPN DOC', 'Cor van der Hart - Mister Fortuna', 'Sport,Documentaire')).toEqual(['ESPN DOC', 'Cor van der Hart - Mister Fortuna'])
    expect(of('NFL', 'New England Patriots - Minnesota Vikings', 'Sport,American football')).toEqual(['New England Patriots - Minnesota Vikings', 'NFL'])
    expect(of('Live: WSL', 'Chelsea v London City Lionesses', 'Sport,Voetbal')).toEqual(['Chelsea v London City Lionesses', 'Live: WSL'])
    expect(of('ESPN Live', 'PSV - Telstar Voorbeschouwing', 'Sport,Voetbal')).toEqual(['PSV - Telstar Voorbeschouwing', 'ESPN Live'])
  })
})
