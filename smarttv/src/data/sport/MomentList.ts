/** data/sport/MomentList.kt: how the replays of today's matches are laid out. Pure rules, the same in both apps. */
import { groupBy, sortedBy } from '../../kit/collections'
import { Follows, type Follow } from './Follows'
import type { LiveSport } from './LiveSport'
import { EventState, MomentKind, type SportEvent } from './Model'

type Moments = LiveSport.MatchMoment[]

export const MomentList = {
  /** Your own clubs first, then the matches being played, then the finished ones; of equals the order they came in. */
  sorted<T>(list: T[], follows: Follow[], event: (item: T) => SportEvent): T[] {
    return sortedBy(list, (it) => {
      const e = event(it)
      if (Follows.clubs(e).some(([k]) => follows.some((f) => f.key === k))) return 0
      return e.state !== EventState.DONE ? 1 : 2
    })
  },

  /** [here]: the match on this channel, its moments oldest first. [others]: every other match with something to see. */
  laid(moments: Moments, current: string | null): { here: Moments; others: Moments[] } {
    const groups = Array.from(groupBy(moments, (it) => it.match.event.id).values())
    const mine = groups.filter((g) => current !== null && (g[0]!.channel.family === current || g[0]!.match.versions.some((it) => it.channel.family === current)))
    // Two matches after each other on one channel: the one being played.
    const here = mine.find((g) => g[0]!.match.event.state !== EventState.DONE) ?? mine[0]
    return { here: here ?? [], others: groups.filter((g) => g !== here) }
  },

  /** What to see to be up to date: the goals and red cards, in the order they happened. */
  missed(moments: Moments): Moments {
    return moments.filter((it) => it.moment.kind !== MomentKind.YELLOW)
  },
}
