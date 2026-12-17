/**
 * ui/ProgrammePage.kt: the page of one programme of the TV guide.
 *
 * SKELETON: [ProgrammePage] is here with its final props so the shell can open it. The page itself is still
 * to be ported into this file.
 */
import type { Airing } from '../data/db/Entities'
import type { LiveChannel } from '../data/LiveChannels'
import type { FilmArt } from '../data/Trends'
import { Todo } from './Todo'

export function ProgrammePage(p: {
  ch: LiveChannel
  airing: Airing
  /** Kotlin's `LiveArt.Art`. */
  art?: FilmArt | null
  onDone: () => void
  onWatch: (ch: LiveChannel) => void
  onReplay: (ch: LiveChannel, airing: Airing) => void
}): JSX.Element {
  return <Todo name="ProgrammePage" detail={p.airing.title} />
}
