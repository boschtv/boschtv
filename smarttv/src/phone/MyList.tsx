import { useState } from 'react'
import type { Card } from '../data/Catalog'
import { useFlow, useLaunched } from '../kit/hooks'
import { useContainer } from '../ui/Components'
import { t } from '../ui/Texts'
import { Empty, Grid, Loading, Scroller } from './parts'
import css from './MyList.module.css'

/** The My List tab: its title, then the titles put on the list, again whenever the list changes. */
export function MyListTab(p: { toTop: number }): JSX.Element {
  const c = useContainer()
  const version = useFlow(c.library.version)
  const [cards, setCards] = useState<Card[] | null>(null)
  useLaunched(
    async (s) => {
      setCards(await s.guard(c.library.myList()))
    },
    [version],
  )
  return (
    <Scroller tabs toTop={p.toTop}>
      <h1 className={css.title}>{t('tab_my_list')}</h1>
      {cards == null ? <Loading /> : cards.length === 0 ? <Empty text={t('nothing_found_filter')} /> : <Grid cards={cards} />}
    </Scroller>
  )
}
