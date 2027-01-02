import { describe, expect, it } from 'vitest'
import { type Candidate, FilmByName } from './FilmByName'

const film = (id: number, year: number | null, ...names: string[]): Candidate => ({ id, names, year })

// The same cases as FilmByNameTest.kt.
describe('FilmByName', () => {
  it('takes the film of that name and year', () => {
    const halloween = [film(1, 1978, 'Halloween'), film(2, 2018, 'Halloween'), film(3, 2007, 'Halloween'), film(4, 2018, 'Halloween Kills')]
    expect(FilmByName.pick('Halloween', 2018, halloween)?.id).toBe(2)
    expect(FilmByName.pick('Halloween', 2008, halloween)?.id).toBe(3)
    expect(FilmByName.pick('Halloween', 2026, halloween)).toBeNull()
    expect(FilmByName.pick('Halloween', null, halloween)).toBeNull()
    expect(FilmByName.pick('Spiderman', null, [film(5, 2002, 'Spider-Man')])?.id).toBe(5)
    expect(FilmByName.pick('Vaiana', 2016, [film(6, 2016, 'Vaiana', 'Moana')])?.id).toBe(6)
  })

  it('never takes a film that only looks like it', () => {
    const found = [film(1, 2019, 'Avengers: Endgame'), film(2, 2026, 'Avengers: Doomsday')]
    expect(FilmByName.pick('Avengers: Endgame Encore', 2026, found)).toBeNull()
    expect(FilmByName.releasesOf('Avengers: Endgame Encore', found).map((c) => c.id)).toEqual([1])
    expect(FilmByName.releasesOf('Avengers: Endgame', found)).toEqual([])
    expect(FilmByName.same('Avengers Endgame Encore', 'Avengers Endgame: Encore')).toBe(true)
    expect(FilmByName.same('', '')).toBe(false)
  })
})
