// Port of GuideTest.kt.
import { describe, expect, it } from 'vitest'
import { GuideGenre } from './GuideGenre'
import { XmlTv, XmlTvProgramme } from './XmlTv'

const any = GuideGenre.any

describe('GuideTest', () => {
  it('genresFromDutchCategories', () => {
    const film = GuideGenre.of(['Film', 'Komedie'])
    expect(any(film, GuideGenre.FILM) && any(film, GuideGenre.COMEDY)).toBe(true)
    expect(any(film, GuideGenre.SERIES)).toBe(false)
    const drama = GuideGenre.of(['Dramaseries'])
    expect(any(drama, GuideGenre.SERIES) && any(drama, GuideGenre.DRAMA)).toBe(true)
    expect(any(GuideGenre.of(['Kinderen', 'Animatie']), GuideGenre.KIDS)).toBe(true)
    expect(any(GuideGenre.of(['Erotiek']), GuideGenre.ADULT)).toBe(true)
    expect(any(GuideGenre.of(['Home & Garden']), GuideGenre.LIFESTYLE)).toBe(true)
    expect(GuideGenre.of(['Overig'])).toBe(0)
  })

  it('matchesAreFootball', () => {
    const match = GuideGenre.of(['Sport', 'Voetbal'], 'UEFA Champions League', 'Arsenal - Real Madrid')
    expect(any(match, GuideGenre.FOOTBALL)).toBe(true)
    // Without categories (the provider's guide) the title still says news or sport.
    expect(any(GuideGenre.of([], 'NOS Journaal'), GuideGenre.NEWS)).toBe(true)
    expect(any(GuideGenre.of([], 'UEFA Champions League'), GuideGenre.SPORT)).toBe(true)
    expect(GuideGenre.of([], 'Wie is de Mol?')).toBe(0)
  })

  it('readsTheFullGuide', async () => {
    const xml = `<?xml version="1.0" encoding="UTF-8"?>
<tv>
  <channel id="NPO.1.nl"><display-name lang="nl">NPO 1</display-name><icon src="https://x/logo.png" /></channel>
  <programme start="20261209002500 +0000" stop="20261209011000 +0000" channel="NPO.1.nl">
    <title lang="nl">Pauw &amp; De Wit</title>
    <sub-title lang="nl">Aflevering 167</sub-title>
    <desc lang="nl">Talkshow over de actualiteit.</desc>
    <credits><actor>Jeroen Pauw</actor><director>X<icon src="https://x/person.jpg"/></director></credits>
    <date>2026</date>
    <category lang="nl">Talkshow</category>
    <icon src="https://x/p.jpg" />
    <episode-num system="onscreen">S2 E167</episode-num>
  </programme>
  <programme start="20261209011000 +0000" stop="20261209020000 +0000" channel="NPO.1.nl">
    <title>Nieuws</title>
    <episode-num system="onscreen">E573486692</episode-num>
  </programme>
  <programme start="20261209020000 +0000" stop="20261209030000 +0000" channel="NPO.1.nl">
    <title>Serie</title>
    <episode-num system="xmltv_ns">1.4.</episode-num>
  </programme>
</tv>`
    const channels: Array<[string, string[]]> = []
    const all: XmlTvProgramme[] = []
    await XmlTv.read(xml, { onChannel: (id, names) => channels.push([id, names]), onProgramme: (p) => all.push(p) })
    expect(channels).toEqual([['NPO.1.nl', ['NPO 1']]])
    expect(all.length).toBe(3)
    const p = all[0] as XmlTvProgramme
    expect(p.title).toBe('Pauw & De Wit')
    expect(p.subtitle).toBe('Aflevering 167')
    expect(p.categories).toEqual(['Talkshow'])
    expect(p.episode).toBe('S2 E167')
    expect(p.image).toBe('https://x/p.jpg')
    expect(p.year).toBe(2026)
    expect(all[1]?.episode).toBeNull() // an internal number, not an episode
    expect(all[2]?.episode).toBe('S2 E5')
  })
})
