/**
 * The data the components draw, under the names Components.kt imports them by. They live in the data
 * layer; this file only gathers them, so a component file has one place to import its types from.
 */
export { Card } from '../../data/Catalog'
export { HomeRow, RowStyle } from '../../data/Recommender'
export { Service } from '../../core/Taxonomy'
export { KIND_SERIES } from '../../data/db/Entities'
