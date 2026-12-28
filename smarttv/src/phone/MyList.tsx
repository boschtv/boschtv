import { useState } from 'react'
import type { Card } from '../data/Catalog'
import { useFlow, useLaunched } from '../kit/hooks'
import { useContainer } from '../ui/Components'
import { t } from '../ui/Texts'
import { DownloadsCard } from './Downloads'
import { Empty, Grid, Loading, Scroller, TabTop } from './parts'

/** The My List tab: its title, then the titles put on the list, again whenever the list changes. */
export function MyListTab(p: { toTop: number }): JSX.Element {
  const c = useContainer()
  const [scrolled, setScrolled] = useState(false)
  const version = useFlow(c.library.version)
  const [cards, setCards] = useState<Card[] | null>(null)
  useLaunched(
    async (s) => {
      setCards(await s.guard(c.library.myList()))
    },
    [version],
  )
  return (
    <Scroller tabs toTop={p.toTop} onScroll={(top) => setScrolled(top > 8)}>
      <TabTop title={t('tab_my_list')} scrolled={scrolled} />
      <DownloadsCard />
      {cards == null ? <Loading /> : cards.length === 0 ? <Empty icon="BookmarkAdd" text={t('my_list_empty')} /> : <Grid cards={cards} />}
    </Scroller>
  )
}
