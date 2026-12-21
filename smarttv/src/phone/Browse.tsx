import type { BrowseArgs } from '../ui/Home'
import { t } from '../ui/Texts'
import { PageBar } from './parts'

/** See all, a person's titles, a service, a genre. To be built. */
export function BrowsePage(p: { args: BrowseArgs }): JSX.Element {
  return <PageBar title={p.args.title} />
}

/** The genres. To be built. */
export function GenresPage(): JSX.Element {
  return <PageBar title={t('tab_genres')} />
}
