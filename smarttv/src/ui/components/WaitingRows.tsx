import { ROW_TITLE_H } from './Rows'
import { POSTER_H, POSTER_W, WIDE_H, WIDE_W } from './Cards'
import { px } from '../../kit/stage'
import css from './WaitingRows.module.css'

/**
 * The places of the first rows while they are being made: names and tiles in a quiet grey, so a page that takes a
 * moment reads as on its way and not as empty. Not at once: a page that is there within a blink shows its rows only.
 */
export function WaitingRows(p: { wide: boolean }): JSX.Element {
  const tile = { width: px(p.wide ? WIDE_W : POSTER_W), height: px(p.wide ? WIDE_H : POSTER_H), marginRight: px(p.wide ? 16 : 12) }
  const tiles = p.wide ? [0, 1, 2, 3] : [0, 1, 2, 3, 4, 5, 6]
  return (
    <div className={css.waiting} data-testid="waiting-rows">
      {[150, 110].map((name) => (
        <div key={name}>
          <div className={css.title} style={{ height: px(ROW_TITLE_H) }}>
            <div className={css.name} style={{ width: px(name) }} />
          </div>
          <div className={css.row}>
            {tiles.map((i) => (
              <div key={i} className={css.tile} style={tile} />
            ))}
          </div>
        </div>
      ))}
    </div>
  )
}
