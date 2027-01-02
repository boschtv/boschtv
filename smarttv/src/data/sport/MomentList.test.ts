import { describe, expect, it } from 'vitest'
import type { LiveChannel } from '../LiveChannels'
import { follow } from './Follows'
import { LiveSport } from './LiveSport'
import { EventState, Moment, MomentKind, Sport, SportEvent, Team } from './Model'
import { MomentList } from './MomentList'

describe('MomentListTest', () => {
  const channel = (family: string) => ({ family, name: family }) as unknown as LiveChannel
  const team = (id: string) => new Team(id, `Club ${id}`, `C${id}`, `C${id}`, [], null, null)
  const event = (id: string, state: EventState, home = id + '1') => new SportEvent(id, Sport.SOCCER, 'ned.1', '', 0, 1, state, '', team(home), team(id + '2'))
  const of = (e: SportEvent, family: string, ...kinds: MomentKind[]) => {
    const m = new LiveSport.Match(e, [new LiveSport.Version(channel(family), null, 0, 1)])
    return kinds.map((k, i) => new LiveSport.MatchMoment(m, new Moment(k, `${i}'`, `P${i}`, true, i), channel(family)))
  }

  it('yourClubsThenPlayingThenFinished', () => {
    const all = [event('a', EventState.DONE), event('b', EventState.LIVE), event('c', EventState.DONE, '6'), event('d', EventState.LIVE)]
    const order = (...keys: string[]) => MomentList.sorted(all, keys.map((k) => follow(1, k, k)), (it) => it).map((it) => it.id)
    expect(order()).toEqual(['b', 'd', 'a', 'c'])
    expect(order('FOOTBALL:6')).toEqual(['c', 'b', 'd', 'a'])
  })

  it('theMatchOnThisChannelApart', () => {
    const over = of(event('a', EventState.DONE), 'one', MomentKind.GOAL)
    const here = of(event('b', EventState.LIVE), 'one', MomentKind.GOAL, MomentKind.RED)
    const other = of(event('c', EventState.LIVE), 'two', MomentKind.GOAL)
    const laid = MomentList.laid([...over, ...here, ...other], 'one')
    // Two after each other on one channel: the one being played.
    expect(laid.here).toEqual(here)
    expect(laid.others).toEqual([over, other])
    expect(MomentList.laid(other, 'one')).toEqual({ here: [], others: [other] })
    expect(MomentList.laid(other, null)).toEqual({ here: [], others: [other] })
  })

  it('whatWasMissedIsGoalsAndRedCardsInOrder', () => {
    const all = of(event('a', EventState.LIVE), 'one', MomentKind.GOAL, MomentKind.YELLOW, MomentKind.RED, MomentKind.GOAL)
    expect(MomentList.missed(all).map((it) => it.moment.minute)).toEqual(["0'", "2'", "3'"])
  })
})
