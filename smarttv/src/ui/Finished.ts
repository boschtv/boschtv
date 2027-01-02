/** Port of ui/Finished.kt. */
import { LiveSport } from '../data/sport/LiveSport'
import { useFlow } from '../kit/hooks'
import { hm } from '../player/TimelineClock'
import { useContainer } from './Components'
import { t } from './Texts'

/** The programme on [family] from [start] to [stop], when the match or session it shows is over before the guide says so. */
export function useFinished(family: string | null | undefined, start: number | null | undefined, stop: number | null | undefined): LiveSport.Finished | null {
  const over = useFlow(useContainer().sport.over)
  return family == null || start == null || stop == null ? null : LiveSport.finishedOn(over, family, start, stop)
}

/** "Next 23:00 Strongest Man": what the guide has after it. */
export function nextLine(f: LiveSport.Finished): string | null {
  return f.next === null ? null : t('up_next', hm(f.next.start), f.next.title)
}
