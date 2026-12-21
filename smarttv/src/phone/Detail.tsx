import { PageBar } from './parts'

/** A film's or series' page. To be built. */
export function DetailPage(p: { titleKey: string }): JSX.Element {
  return <PageBar title={p.titleKey} />
}
