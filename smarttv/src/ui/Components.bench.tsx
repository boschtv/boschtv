/** Benches of the shared components with real data. The parts on their own are in the gallery (#gallery). */
import { useEffect } from 'react'
import { TitleQuery } from '../data/Catalog'
import { HomeRow } from '../data/Recommender'
import { useFocusRequester } from '../kit/focus/react'
import type { Benches } from '../workbench'
import { CardRow, type Card } from './Components'

function Row(p: { cards: Card[] }): JSX.Element {
  const first = useFocusRequester()
  useEffect(() => {
    first.requestFocus()
  }, [first])
  return (
    <div style={{ position: 'absolute', left: 0, top: 240, right: 0 }}>
      <CardRow row={new HomeRow('bench', 'Films of the provider', p.cards)} onFocus={() => {}} onClick={() => {}} firstFocus={first} testId="row-bench" />
    </div>
  )
}

export const benches: Benches = {
  /** #bench/row: the first films of the catalog in one row. Proves the login, the catalog and the pictures. */
  row: async (_params, c) => <Row cards={await c.catalog.cards(new TitleQuery({ limit: 20 }))} />,
}
