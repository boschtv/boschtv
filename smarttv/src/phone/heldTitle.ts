import type { Card } from '../data/Catalog'
import type { Soon } from '../data/EpisodeDates'
import { MutableStateFlow } from '../kit/flow'

/** The title whose menu is open (TitleMenu.tsx), and the row it was held in. */
export const titleMenu = {
  shown: new MutableStateFlow<{ readonly card: Card; readonly row?: string } | null>(null),
  open(card: Card, row?: string): void {
    titleMenu.shown.value = { card, row }
  },
}

/** The episode still to come whose sheet is open (EpisodeSheet.tsx). */
export const episodeSheet = {
  shown: new MutableStateFlow<{ readonly card: Card; readonly soon: Soon } | null>(null),
  open(card: Card, soon: Soon): void {
    episodeSheet.shown.value = { card, soon }
  },
}
