import type { Card } from '../data/Catalog'
import { MutableStateFlow } from '../kit/flow'

/** The title whose menu is open (TitleMenu.tsx), and the row it was held in. */
export const titleMenu = {
  shown: new MutableStateFlow<{ readonly card: Card; readonly row?: string } | null>(null),
  open(card: Card, row?: string): void {
    titleMenu.shown.value = { card, row }
  },
}
