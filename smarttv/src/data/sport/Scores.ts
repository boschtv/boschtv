import { MutableStateFlow } from '../../kit/flow'
import type { MatchAlerts } from './MatchAlerts'
import { EventState, type SportEvent } from './Model'

const hide = new MutableStateFlow(false)
const shown = new MutableStateFlow<Set<string>>(new Set())

/**
 * No spoilers: with [hide] on (Settings, or the menu of a match) no score, scorer or winner is written anywhere until
 * you ask for that match. [shown]: the matches you asked for, until the app is closed.
 */
export const Scores = {
  hide,
  shown,

  /** Before the start there is nothing to give away. */
  visible(e: SportEvent, isHidden: boolean = hide.value, asked: Set<string> = shown.value): boolean {
    return !isHidden || e.state === EventState.PRE || asked.has(e.id)
  },

  toggle(e: SportEvent): void {
    shown.update((old) => {
      const next = new Set(old)
      if (!next.delete(e.id)) next.add(e.id)
      return next
    })
  },

  /** What an alert may still say: that it starts, that it is half-time or over, not what happened in it. */
  tells(e: SportEvent, c: MatchAlerts.Change): boolean {
    return Scores.visible(e) || (c.name !== 'Scored' && c.name !== 'SentOff' && c.name !== 'Finished')
  },
}
