import { describe, expect, it } from 'vitest'
import { WrongNumbers, type Listed } from './WrongNumbers'

const film = (tmdb: number, name: string, year: number | null): Listed => ({ key: `m:t${tmdb}`, name, year })

function strays(...films: Listed[]): string[] {
  const wrong = new WrongNumbers<Listed>()
  for (const f of films) wrong.suspect(f, films.filter((o) => o.key === f.key && o !== f))
  for (const f of films) wrong.see(f)
  return wrong.found().map((f) => `${f.name} ${f.year}`).sort()
}

const endgame = film(299534, 'Avengers: Endgame', 2019)
const doomsday = film(1003596, 'Avengers: Doomsday', 2026)
const encore = film(1003596, 'Avengers: Endgame Encore', 2026)

// The same cases as WrongNumbersTest.kt.
describe('WrongNumbers', () => {
  it('an edition of another film is in the wrong place', () => {
    expect(strays(endgame, doomsday, encore)).toEqual(['Avengers: Endgame Encore 2026'])
    expect(strays(encore, doomsday, endgame)).toEqual(['Avengers: Endgame Encore 2026'])
    // Also where the viewer's languages leave out the film whose number it is.
    expect(strays(endgame, encore)).toEqual(['Avengers: Endgame Encore 2026'])
  })

  it('also without that other film in the list', () => {
    expect(strays(doomsday, encore)).toEqual(['Avengers: Endgame Encore 2026'])
    expect(strays(encore, doomsday)).toEqual(['Avengers: Endgame Encore 2026'])
    for (const name of ['Avengers Endgame Encore 2026', 'Avengers: Endgame - Encore Re-Release', 'Avengers: Endgame Extended Cut']) {
      expect(strays(doomsday, film(1003596, name, null))).toEqual([`${name} null`])
    }
    const edition = film(1003596, 'Avengers: Endgame Encore Edition', 2026)
    expect(strays(encore, doomsday, edition)).toEqual(['Avengers: Endgame Encore 2026', 'Avengers: Endgame Encore Edition 2026'])
  })

  it('the same name and year under another number', () => {
    const there = film(1003596, 'Avengers: Endgame', 2019)
    expect(strays(endgame, doomsday, there)).toEqual(['Avengers: Endgame 2019'])
    expect(strays(endgame, doomsday, there, encore)).toEqual(['Avengers: Endgame 2019', 'Avengers: Endgame Encore 2026'])
  })

  it('a translated name stays', () => {
    expect(strays(
      film(150540, 'Inside Out', 2015), film(150540, 'Binnenstebuiten', 2015),
      film(1022789, 'Inside Out 2', 2024), film(1022789, 'Binnenstebuiten 2', 2024),
      film(36668, 'X-Men: The Last Stand', 2006), film(36668, 'X-Men 3: Het laatste verbond', 2006), film(76640, 'The Last Stand', 2013),
      // Two films of one name, each with a translation.
      film(1, 'Silent Night', 2021), film(1, 'Stille nacht', 2021), film(2, 'Silent Night', 2023), film(2, 'Stille nacht', 2023),
    )).toEqual([])
  })

  it('an edition of the film itself stays', () => {
    expect(strays(endgame, film(299534, 'Avengers: Endgame Extended Edition', 2019))).toEqual([])
    expect(strays(film(1, 'Encore', 1951), film(2, 'Uncut Gems', 2019), film(3, 'Gems', 2000))).toEqual([])
    // Nothing else goes by this number, or only other editions of it: nothing says it is another film.
    expect(strays(encore)).toEqual([])
    expect(strays(encore, film(1003596, 'Avengers: Endgame Extended Cut', 2019))).toEqual([])
    // Beside a translation there is one name that is the film's own.
    expect(strays(film(1, 'Dune 2 IMAX', 2024), film(1, 'Dune Part 2', 2024), film(1, 'Çöl Gezegeni 2', 2024))).toEqual([])
  })

  it('names that are all another film’s are left alone', () => {
    expect(strays(film(1, 'Heat', 1995), film(1, 'Ronin', 1998), film(2, 'Heat', 1995), film(3, 'Ronin', 1998))).toEqual([])
  })
})
