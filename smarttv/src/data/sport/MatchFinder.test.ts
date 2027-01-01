// Port of MatchFinderTest.kt. Guide titles as providers wrote them on 2026-12-09, against that evening's ESPN scoreboard.
import { describe, expect, it } from 'vitest'
import { sorted } from '../../kit/collections'
import { EspnParser } from './EspnParser'
import { at, fixture } from './Fixtures'
import { EventVersion, GuideItem, MatchFinder } from './MatchFinder'
import { EventState, SessionKind, Sport, SportEvent, Team } from './Model'

const cl = EspnParser.soccer(fixture('champions-league.json'))
const byId = (list: SportEvent[], id: string) => list.find((it) => it.id === id)!
const arsenal = byId(cl, '401915367')
const dortmund = byId(cl, '401915368')
const psv = byId(cl, '401915366')
const lask = byId(cl, '401915281')
const lens = byId(cl, '401915370')

interface ItemOptions {
  subtitle?: string | null
  from?: string
  to?: string
  country?: string | null
  channel?: string
  key?: string
  category?: string | null
  day?: string
  description?: string | null
}

function item(title: string, o: ItemOptions = {}): GuideItem {
  const channel = o.channel ?? 'Ziggo Sport'
  const day = o.day ?? '2026-12-09'
  const start = at(`${day}T${o.from ?? '19:55'}:00Z`)
  let stop = at(`${day}T${o.to ?? '22:05'}:00Z`)
  if (stop <= start) stop += 24 * 3600_000
  return new GuideItem(o.key ?? channel, channel, o.country !== undefined ? o.country : 'NL', start, stop, title, o.subtitle ?? null, o.description ?? null, o.category !== undefined ? o.category : 'Sport')
}

const yes = (e: SportEvent, i: GuideItem) => expect(MatchFinder.matches(e, i), `${i.title} | ${i.subtitle}`).toBe(true)
const no = (e: SportEvent, i: GuideItem) => expect(MatchFinder.matches(e, i), `${i.title} | ${i.subtitle}`).toBe(false)

const f1 = EspnParser.f1(fixture('f1-abu-dhabi.json'))
const session = (kind: SessionKind, n: number = 0) => f1.find((it) => it.f1!.kind === kind && (n === 0 || it.f1!.number === n))!

describe('MatchFinderTest', () => {
  it('aRoundTheGuideNamesOnlyByItsLeagueGoesOnItsChannelsAsAGuess', () => {
    // A Friday in the Keuken Kampioen Divisie: one match named, the rest only "the league" on ESPN 2 and 3.
    const league = arsenal.leagueName
    const guide = [
      item(`${league}: Arsenal - Real Madrid`, { channel: 'Ziggo Sport' }),
      item(league, { channel: 'ESPN 2' }),
      item(league, { channel: 'ESPN 3' }),
      item(`${league} samenvatting`, { channel: 'ESPN 4', from: '22:05', to: '22:30' }),
      item('ESPN Schakelen', { channel: 'ESPN 1' }),
    ]
    const named = MatchFinder.find([arsenal, dortmund], guide)
    expect(named.get(arsenal.id)?.map((it) => it.channelName)).toEqual(['Ziggo Sport'])
    expect(named.get(dortmund.id)).toBeUndefined()
    const round = MatchFinder.round([arsenal, dortmund], guide, named)
    expect(round.get(arsenal.id)).toBeUndefined()
    // The channels it may be on, then the show that switches between all of them.
    expect(sorted(round.get(dortmund.id)!.filter((it) => !it.switching).map((it) => it.channelName))).toEqual(['ESPN 2', 'ESPN 3'])
    const last = round.get(dortmund.id)!
    expect(last[last.length - 1]!.channelName).toBe('ESPN 1')
    expect(round.get(dortmund.id)!.every((it) => it.guess)).toBe(true)
  })

  it('dutchGuideHasTheMatchBelowTheCompetition', () => {
    yes(arsenal, item('UEFA Champions League', { subtitle: 'Arsenal - Real Madrid', from: '20:00', to: '22:00' }))
    yes(psv, item('UEFA Champions League', { subtitle: 'PSV - Atlético Madrid', from: '19:50', to: '22:05' }))
    yes(dortmund, item('UEFA Champions League', { subtitle: 'Borussia Dortmund - Internazionale' }))
    yes(lask, item('UEFA Champions League', { subtitle: 'LASK Linz - Fenerbahçe', from: '19:55', to: '22:00' }))
  })

  it('clubsTheGuideCallsByAnotherName', () => {
    // Ziggo Sport's guide on 2026-12-10 (times in UTC); ESPN has Sint-Truidense and AGF.
    const conf = EspnParser.soccer(fixture('conference-league.json'))
    const ajax = byId(conf, '401915630')
    const twente = byId(conf, '401915795')
    yes(ajax, item('UEFA Conference League', { subtitle: 'STVV - Ajax', from: '20:00', to: '22:00', day: '2026-12-10' }))
    yes(twente, item('UEFA Conference League', { subtitle: 'Aarhus GF - FC Twente', from: '20:20', to: '22:10', day: '2026-12-10' }))
    no(twente, item('UEFA Conference League', { subtitle: 'STVV - Ajax', from: '20:00', to: '22:00', day: '2026-12-10' }))
  })

  it('otherCountriesPutTheMatchInTheTitle', () => {
    yes(dortmund, item('Fudbal - Liga šampiona: Borussia Dortmund - Inter', { country: 'RS' }))
    yes(dortmund, item('LIVE Champions League: Borussia Dortmund-Inter Etapa 6', { country: 'RO' }))
    yes(dortmund, item('UEFA Champions League: Dortmund - Inter', { country: 'DE' }))
    yes(arsenal, item('Arsenal / Real Madrid', { from: '19:30', to: '22:15', country: 'UK' }))
    yes(arsenal, item('Arsenal FC - Real Madrid CF', { country: 'ES' }))
    yes(psv, item('PSV x Atlético de Madrid - Ao Vivo', { country: 'BR' }))
    yes(lens, item('Lens - Bodø/Glimt', { country: 'NO' }))
    yes(lens, item('RC Lens - FK Bodo/Glimt', { country: 'FR' }))
  })

  it('anotherMatchIsNotThisOne', () => {
    no(arsenal, item('UEFA Champions League: Dortmund - Inter', { country: 'DE' }))
    no(arsenal, item('UEFA Champions League', { subtitle: 'Liverpool - FC Porto' }))
    no(dortmund, item('UEFA Champions League', { subtitle: 'Arsenal - Real Madrid' }))
    // One club is not enough.
    no(arsenal, item('Arsenal TV', { subtitle: 'Arsenal - Classic Matches' }))
  })

  it('showsAboutTheMatchAreNotTheMatch', () => {
    no(dortmund, item('Radiocronaca - Borussia Dortmund-Inter', { country: 'IT' }))
    no(arsenal, item('UEFA Champions League Highlights', { subtitle: 'Arsenal - Real Madrid', from: '20:00', to: '21:00', country: 'UK' }))
    no(arsenal, item('UEFA Champions League Hoogtepunten', { subtitle: 'Arsenal - Real Madrid', from: '20:00', to: '21:00' }))
    no(arsenal, item('Champions League samenvattingen', { subtitle: 'Arsenal - Real Madrid', from: '20:00', to: '21:00' }))
    no(arsenal, item('UEFA Champions League Studio', { subtitle: 'Arsenal - Real Madrid', from: '19:00', to: '20:30' }))
    no(arsenal, item('UEFA Matchday', { subtitle: 'Arsenal - Real Madrid', from: '19:45', to: '21:00' }))
    no(arsenal, item('Goals Show', { subtitle: 'Arsenal - Real Madrid', from: '20:00', to: '22:00', country: 'UK' }))
    no(arsenal, item('ZDFsportstudio UEFA Champions League', { subtitle: 'Arsenal - Real Madrid', from: '19:45', to: '22:00', country: 'DE' }))
    no(arsenal, item('Voetbalpraat', { subtitle: 'Arsenal - Real Madrid', from: '20:00', to: '21:00', category: 'Sport,Sporttalkshow' }))
    // Not on at kick-off: the replay later that night, and a short news item.
    no(arsenal, item('UEFA Champions League', { subtitle: 'Arsenal - Real Madrid', from: '23:00', to: '01:00' }))
    no(arsenal, item('Sportnieuws', { subtitle: 'Arsenal - Real Madrid', from: '20:00', to: '20:10' }))
  })

  it('versionsInTheViewersLanguageFirst', () => {
    const guide = [
      item('Arsenal / Real Madrid', { from: '19:30', to: '22:15', country: 'UK', channel: 'TNT Sports 1' }),
      item('Arsenal - Real Madrid', { from: '19:45', to: '22:00', country: 'BE', channel: 'Play Sports 2' }),
      item('UEFA Champions League: Arsenal - Real Madrid', { country: 'DE', channel: 'DAZN 1' }),
      item('UEFA Champions League', { subtitle: 'Arsenal - Real Madrid', from: '20:00', to: '22:00', channel: 'Ziggo Sport 2' }),
      item('Arsenal - Real Madrid', { country: 'BE', channel: 'RTL Tipik (FR)' }),
      item('Arsenal / Real Madrid', { from: '19:30', to: '22:15', country: 'UK', channel: 'TNT Sports 1 HD', key: 'TNT Sports 1' }),
      item('UEFA Champions League: Dortmund - Inter', { country: 'DE', channel: 'DAZN 2' }),
    ]
    const found = MatchFinder.find(cl, guide)
    const forArsenal = found.get(arsenal.id) as EventVersion[]
    expect(forArsenal.map((it) => it.channelName)).toEqual(['Ziggo Sport 2', 'Play Sports 2', 'TNT Sports 1', 'DAZN 1', 'RTL Tipik (FR)'])
    expect(forArsenal.map((it) => it.language)).toEqual(['nl', 'nl-BE', 'en', 'de', 'fr'])
    expect(found.get(dortmund.id)!.map((it) => it.channelName)).toEqual(['DAZN 2'])
    expect(found.get(lens.id)).toBeUndefined()
    // An English viewer gets the English channel first.
    expect(MatchFinder.find(cl, guide, 'en').get(arsenal.id)![0]!.channelName).toBe('TNT Sports 1')
  })

  it('languageFromCountry', () => {
    expect(MatchFinder.languageOf('NL')).toBe('nl')
    expect(MatchFinder.languageOf('BE', 'Play Sports 1')).toBe('nl-BE')
    expect(MatchFinder.languageOf('BE', 'Eleven Pro League 1 (FR)')).toBe('fr')
    expect(MatchFinder.languageOf('be', 'RTBF La Une')).toBe('fr')
    expect(MatchFinder.languageOf('UK')).toBe('en')
    expect(MatchFinder.languageOf('US')).toBe('en')
    expect(MatchFinder.languageOf('AT')).toBe('de')
    expect(MatchFinder.languageOf('CH', 'Blue Sport 1')).toBe('de')
    expect(MatchFinder.languageOf('CH', 'RTS 2')).toBe('fr')
    expect(MatchFinder.languageOf('BR')).toBe('pt')
    expect(MatchFinder.languageOf('PL')).toBe('pl')
    expect(MatchFinder.languageOf(null)).toBeNull()
  })

  it('f1Sessions', () => {
    const race = session(SessionKind.RACE) // 2026-12-06 13:00
    const quali = session(SessionKind.QUALIFYING) // 2026-12-05 14:00
    yes(race, item('Formule 1', { subtitle: 'GP van Abu Dhabi: Race', from: '12:30', to: '15:30', channel: 'Viaplay TV', day: '2026-12-06' }))
    yes(race, item('Abu Dhabi Grand Prix', { subtitle: null, from: '12:00', to: '16:00', country: 'UK', channel: 'Sky Sports F1', day: '2026-12-06' }))
    yes(race, item('F1: Gran Premio di Abu Dhabi - Gara', { subtitle: null, from: '12:45', to: '15:15', country: 'IT', day: '2026-12-06' }))
    yes(quali, item('Formule 1', { subtitle: 'GP van Abu Dhabi: Kwalificatie', from: '13:30', to: '15:30', day: '2026-12-05' }))
    yes(session(SessionKind.PRACTICE, 3), item('Formule 1', { subtitle: 'Vrije training 3', from: '10:25', to: '11:35', day: '2026-12-05' }))

    // A session word that names another session.
    no(quali, item('Formule 1', { subtitle: 'GP van Abu Dhabi: Race', from: '13:30', to: '15:30', day: '2026-12-05' }))
    no(race, item('Formula 1 Sprint', { subtitle: null, from: '12:30', to: '14:00', country: 'UK', day: '2026-12-06' }))
    no(session(SessionKind.PRACTICE, 3), item('F1 Practice 2', { subtitle: null, from: '10:25', to: '11:35', country: 'UK', day: '2026-12-05' }))
    // What the guides of other countries call it, and the races it is not: another Grand Prix again, another year.
    const show = (title: string, subtitle: string | null, category: string, to: string = '15:15') =>
      item(title, { subtitle, from: '12:55', to, country: null, category, day: '2026-12-06' })
    yes(race, show('Formel 1: Großer Preis von Abu Dhabi', 'Rennen', 'Formel 1'))
    yes(race, show('GP Abu Dhabi: Gara', null, 'Sport, Motori'))
    yes(race, show('Fórmula 1 2026 - Etihad Airways Abu Dhabi GP - Corrida', 'Fia F1 World Championship 2026', 'Automobilismo'))
    yes(race, show('Formule 1', 'Grand Prix d’Abou Dhabi : la course', 'Sport'))
    no(race, show('GP Canada: Gara', null, 'Sport, Motori'))
    no(race, show('F1 - GP de Austria', 'Carrera', 'Deportes'))
    no(race, show('Formel 1: Großer Preis von Mexiko', 'Rennen', 'Formel 1'))
    no(race, show('Formel 2: Großer Preis von Abu Dhabi', 'Rennen', 'Motorsport'))
    no(race, show('Formula 1 2019: Abu Dhabi GP', 'Race', 'Motorsport'))
    no(race, show('F1 Front Row', 'Abu Dhabi GP', 'Motorsport'))
    no(race, show('MotoGP: Race', null, 'Motorsport'))
    // A race takes more than an hour, and the talk before it ends when it starts.
    no(race, show('Formule 1', 'GP van Abu Dhabi: Race', 'Sport', '13:50'))
    no(race, item('Formule 1', { subtitle: 'GP van Abu Dhabi: Voorbeschouwing', from: '12:00', to: '13:00', day: '2026-12-06' }))
    // Shows around F1, and the replay days later.
    no(race, item('F1 Academy Highlights', { subtitle: 'GP van Nederland', from: '12:30', to: '14:00', day: '2026-12-06' }))
    no(race, item('Formule 1 - In de Slipstream', { subtitle: 'GP van Abu Dhabi', from: '12:30', to: '14:00', category: 'Sporttalkshow', day: '2026-12-06' }))
    no(race, item('Formule 1', { subtitle: 'GP van Abu Dhabi: Race', from: '19:30', to: '22:00', day: '2026-12-09' }))
    no(race, item('UEFA Champions League', { subtitle: 'Arsenal - Real Madrid', from: '12:30', to: '15:00', day: '2026-12-06' }))
  })

  // The Friday evening of 2027-01-01 as Sky Sports and Play Sports had it in the guide (times in UTC).
  const league = { from: '19:30', to: '22:30', day: '2027-01-01', country: 'UK', category: null }
  const leeds = new SportEvent(
    'leeds', Sport.SOCCER, 'eng.1', 'Premier League', at('2027-01-01T20:00:00Z'), at('2027-01-01T22:00:00Z'), EventState.LIVE, "20'",
    new Team('357', 'Leeds United', 'Leeds', 'LEE', [], null, null), new Team('368', 'Everton', 'Everton', 'EVE', [], null, null),
  )
  const host = 'Leeds United play host to Everton at Elland Road in the Premier League.'

  it('aMatchOnlyTheDescriptionNames', () => {
    yes(leeds, item('Friday Night Football', { ...league, description: host }))
    yes(leeds, item('Live FNF', { ...league, description: 'Leeds United v Everton (Kick-off 8.00pm). Coverage from Elland Road.' }))
    // Not a word of who plays.
    no(leeds, item('Premier League', { ...league, description: 'Vanuit Elland Road in Leeds.' }))
    no(leeds, item('Friday Night Football', { ...league, description: 'Everton travel to Elland Road.' }))
  })

  it('aDescriptionThatIsNotOfTheMatchItself', () => {
    no(leeds, item('Friday Night Football', { ...league, description: 'Highlights of Leeds United v Everton.' }))
    no(leeds, item('The Football Show', { ...league, description: host }))
    no(leeds, item('Sky Sports News', { ...league, description: host }))
    no(leeds, item('Women’s Football', { ...league, description: 'Leeds United Women v Everton Women.' }))
    // Another match by its title, too short, over before it is well on its way, and a repeat at night.
    no(leeds, item('Arsenal v Chelsea', { ...league, description: 'After Leeds United v Everton, more football.' }))
    no(leeds, item('Friday Night Football', { ...league, from: '19:55', to: '20:25', description: host }))
    no(leeds, item('Friday Night Football', { ...league, from: '18:00', to: '20:30', description: host }))
    no(leeds, item('Friday Night Football', { ...league, from: '23:30', to: '01:30', description: host }))
  })

  it('aDescriptionWithTwoMatchesIsOfNeither', () => {
    const both = item('Football', { ...league, day: '2026-12-09', from: '19:30', to: '22:30', description: 'Arsenal v Real Madrid and Borussia Dortmund v Internazionale.' })
    expect(MatchFinder.find([arsenal, dortmund], [both]).size).toBe(0)
    expect(MatchFinder.find([arsenal], [both]).size).toBe(1)
  })

  it('theOtherChannelsOfItsLeagueComeAfterTheOnesThatShowIt', async () => {
    const guide = [
      item('Premier League', { ...league, channel: 'Play Sports 1', country: 'BE', description: 'Vanuit Elland Road in Leeds.' }),
      item('Friday Night Football', { ...league, channel: 'Sky Sports Main Event', description: host }),
      item('Premier League samenvatting', { ...league, channel: 'Play Sports 2', country: 'BE' }),
    ]
    const found = (await MatchFinder.inTurns([leeds], guide, 'nl', [])).get('leeds')!
    expect(found.map((it) => [it.channelName, it.guess])).toEqual([['Sky Sports Main Event', false], ['Play Sports 1', true]])
  })

  it('in turns finds what one go finds, guesses too', async () => {
    const shows = [
      item('UEFA Champions League', { subtitle: 'Arsenal - Real Madrid', channel: 'One', key: '1' }),
      item('Arsenal / Real Madrid', { subtitle: null, channel: 'Two', key: '2', country: 'UK' }),
      item('UEFA Champions League', { subtitle: null, channel: 'Three', key: '3' }),
      item('Journaal', { subtitle: null, channel: 'Four', key: '4' }),
    ]
    const named = MatchFinder.find(cl, shows, 'nl', [])
    const whole = new Map([...named, ...MatchFinder.round(cl, shows, named, 'nl', [])])
    const turns = await MatchFinder.inTurns(cl, shows, 'nl', [])
    // Next to a match that was found, its league's channels are a guess.
    named.forEach((v, id) => expect(turns.get(id)!.slice(0, v.length)).toEqual(v))
    expect(turns.get(arsenal.id)!.slice(named.get(arsenal.id)!.length).map((it) => [it.channelName, it.guess])).toEqual([['Three', true]])
    expect(new Map([...turns].map(([id, v]) => [id, v.slice(0, whole.get(id)!.length)]))).toEqual(whole)
    expect(whole.size).toBeGreaterThan(0)
  })

  it('alertsOnlyForWhatCanBeLive', () => {
    const start = at('2026-12-09T19:00:00Z')
    expect(MatchFinder.mayBeLive('Ajax - PSV', null, 'Sport|Voetbal', start, start + 120 * 60_000), 'Ajax - PSV |  | 120').toBe(true)
    expect(MatchFinder.mayBeLive('Ajax vs. PSV', null, 'Sport|Voetbal', start, start + 120 * 60_000), 'Ajax vs. PSV |  | 120').toBe(true)
    expect(MatchFinder.mayBeLive('Formule 1: GP van Abu Dhabi, Race', null, 'Sport|Voetbal', start, start + 120 * 60_000), 'Formule 1: GP van Abu Dhabi, Race |  | 120').toBe(true)
    expect(MatchFinder.mayBeLive('Ajax - PSV', null, 'Sport|Voetbal', start, start + 30 * 60_000), 'Ajax - PSV |  | 30').toBe(false)
    expect(MatchFinder.mayBeLive('Ajax - PSV', 'Samenvatting', 'Sport|Voetbal', start, start + 120 * 60_000), 'Ajax - PSV | Samenvatting | 120').toBe(false)
    expect(MatchFinder.mayBeLive('Ajax - PSV (rerun)', null, 'Sport|Voetbal', start, start + 120 * 60_000), 'Ajax - PSV (rerun) |  | 120').toBe(false)
    expect(MatchFinder.mayBeLive('Ajax - PSV 2019', null, 'Sport|Voetbal', start, start + 120 * 60_000), 'Ajax - PSV 2019 |  | 120').toBe(false)
    expect(MatchFinder.mayBeLive('Ajax - PSV 2026', null, 'Sport|Voetbal', start, start + 120 * 60_000), 'Ajax - PSV 2026 |  | 120').toBe(true)
    expect(MatchFinder.mayBeLive('Studio Sport', null, 'Sport|Voetbal', start, start + 120 * 60_000), 'Studio Sport |  | 120').toBe(false)
  })
})
