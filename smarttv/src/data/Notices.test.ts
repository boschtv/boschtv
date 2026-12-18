import { describe, expect, it } from 'vitest'
import { MemoryStorage, Prefs } from './Prefs'
import { Notices } from './Notices'
import { Scope } from '../kit/scope'
import { MatchAlerts } from './sport/MatchAlerts'

const now = 1_765_000_000_000

describe('Notices', () => {
  it('keepsWhatWasSaved', () => {
    const list = [new Notices.Notice(now - 60_000, '⚽ Goal\tPSV', 'PSV 1 – 0 Ajax\nESPN 1', 'espn1'), new Notices.Notice(now - 120_000, 'NOS Journaal', 'NPO 1 · 20:00', null)]
    const back = Notices.parse(Notices.format(list), now)
    expect(back.length).toBe(2)
    expect(back[0]!.title).toBe('⚽ Goal PSV')
    expect(back[0]!.line).toBe('PSV 1 – 0 Ajax ESPN 1')
    expect(back[0]!.family).toBe('espn1')
    expect(back[1]!.family).toBeNull()
  })

  it('dropsOldOnesAndKeepsForty', () => {
    const old = new Notices.Notice(now - 8 * 86_400_000, 'old', '', null)
    const many = Array.from({ length: 50 }, (_, i) => new Notices.Notice(now - (i + 1) * 1000, 'n' + (i + 1), '', null))
    const kept = Notices.keep(many.concat([old]), now)
    expect(kept.length).toBe(40)
    expect(kept[0]!.title).toBe('n1')
  })

  it('ignoresBrokenLines', () => {
    expect(Notices.parse('garbage\nnot\ta\tnumber', now).length).toBe(0)
  })

  it('alertNamesRoundTrip', () => {
    const names = MatchAlerts.parseNames('e:123\tElche - Sevilla · Ziggo Sport 2 · 21:00\na:ziggo2|1765\tPSV - Ajax\nbroken')
    expect(names.get('e:123')).toBe('Elche - Sevilla · Ziggo Sport 2 · 21:00')
    expect(names.get('a:ziggo2|1765')).toBe('PSV - Ajax')
    expect(names.size).toBe(2)
  })

  it('keeps a goal or card to see again, and survives a restart of the list', async () => {
    const list = [new Notices.Notice(now, 'Goal', 'x', 'f', 'e:1', "23' Taylor")]
    const back = Notices.parse(Notices.format(list), now)
    expect([back[0]!.event, back[0]!.moment]).toEqual(['e:1', "23' Taylor"])
  })
})

describe('Notices (the running list)', () => {
  const tick = () => new Promise((r) => setTimeout(r, 5))

  it('adds newest first, counts what came in since the list was opened, and saves', async () => {
    const prefs = new Prefs(new MemoryStorage())
    const notices = new Notices(prefs, new Scope())
    notices.start()
    await tick()
    notices.add('One', 'a', null)
    await tick()
    notices.add('Two', 'b', 'f')
    await tick()
    expect(notices.list.value.map((n) => n.title)).toEqual(['Two', 'One'])
    expect(notices.unseen.value).toBe(2)
    notices.markSeen()
    await tick()
    expect(notices.unseen.value).toBe(0)
    const again = new Notices(prefs, new Scope())
    again.start()
    await tick()
    expect(again.list.value.map((n) => n.title)).toEqual(['Two', 'One'])
    expect(again.unseen.value).toBe(0)
    again.clear()
    await tick()
    expect(again.list.value).toEqual([])
    expect(await prefs.notices()).toBe('')
  })
})
