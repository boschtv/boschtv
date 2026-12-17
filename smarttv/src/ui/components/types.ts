/**
 * The shapes of the data the components draw, as far as they use them: `data.Card`, `data.HomeRow`,
 * `data.RowStyle` (Catalog.kt, Recommender.kt) and `core.Service`. The data layer is ported elsewhere;
 * once `src/data/Catalog.ts` and `src/data/Recommender.ts` exist, import from there and drop these.
 * The fields keep the Kotlin names, so the real classes fit here as they are.
 */

export interface Card {
  key: string
  kind: number
  title: string
  year: number | null
  poster: string | null
  backdrop: string | null
  rating?: number
  genres?: number
  services?: number
  flags?: number
  plot?: string | null
  progress?: number | null
  label?: string | null
  wideImage?: string | null
  /** TMDB's title logo; "" = none, null = not known yet. */
  logo?: string | null
  /** TMDB's backdrop with the title in it; "" = none, null = not known yet. */
  keyArt?: string | null
  altBackdrop?: string | null
  /** The word on the tile when something is new (Card.newBadge in Kotlin, a computed property there). */
  newBadge?: string | null
}

export enum RowStyle {
  POSTER = 'POSTER',
  WIDE = 'WIDE',
  SERVICES = 'SERVICES',
  TOP = 'TOP',
}

/** A streaming service as a row of logos shows it (core/Service.kt). */
export interface Service {
  name: string
  label: string
  /** Brand colour, as a CSS colour. */
  color: string
}

export interface HomeRow {
  id: string
  title: string
  cards: readonly Card[]
  style?: RowStyle
  services?: readonly Service[]
  /** Opens the full grid for this row ("See all"); any value means there is one. */
  more?: unknown
}

/** `data.db.KIND_SERIES`. */
export const KIND_SERIES = 1
