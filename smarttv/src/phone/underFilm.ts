/**
 * The page behind a film that is dragged, or goes back to small. In a browser the film simply lies over the page.
 * In the app VLC draws under the page (player/engine/NativeEngine.ts), so the page has a hole where the film is,
 * which goes along with it.
 */

/** On the body while a finger drags the player (gestures.ts). */
export const FILM_DRAGS = 'data-film-drags'
/** On the body while the film goes from small to big ('big') or back ('small') by itself (Player.tsx). */
export const FILM_MOVES_TO = 'data-film-moves'

type Point = readonly [number, number]

/** Everything but the [film]'s corners, for a page whose own top left is at [at]. */
export function around(film: readonly Point[], at: Point): string {
  const far = 9999
  const inner = film.map(([x, y]) => `${(x - at[0]).toFixed(1)} ${(y - at[1]).toFixed(1)}`).join('L')
  return `path(evenodd, "M${-far} ${-far}H${far}V${far}H${-far}ZM${inner}Z")`
}

/** Where the film is on the screen now: all of a big player (black beside the picture too), else its box, turned or not. */
function corners(player: HTMLElement): Point[] {
  const all = player.getBoundingClientRect()
  const turn = player.querySelector<HTMLElement>('.phone-player-turn')
  const box = player.querySelector<HTMLElement>('.phone-player-box')
  if (player.classList.contains('phone-player-big') || !turn || !box) {
    return [[all.left, all.top], [all.right, all.top], [all.right, all.bottom], [all.left, all.bottom]]
  }
  const m = new DOMMatrix(getComputedStyle(turn).transform)
  const l = box.offsetLeft
  const t = box.offsetTop
  const r = l + box.offsetWidth
  const b = t + box.offsetHeight
  return ([[l, t], [r, t], [r, b], [l, b]] as const).map(([x, y]): Point => [all.left + m.a * x + m.c * y + m.e, all.top + m.b * x + m.d * y + m.f])
}

let following = false

/** From now until the film is neither dragged nor moving, the page keeps clear of it. Call it with the body's mark set. */
export function followFilm(): void {
  if (following || !document.body.hasAttribute('data-see-through')) return
  following = true
  const step = () => {
    const page = document.querySelector<HTMLElement>('.phone-screens')
    const player = document.querySelector<HTMLElement>('.phone-player')
    const on = document.body.hasAttribute(FILM_DRAGS) || document.body.hasAttribute(FILM_MOVES_TO)
    if (!on || !page || !player) {
      following = false
      if (page) page.style.clipPath = ''
      return
    }
    const at = page.getBoundingClientRect()
    page.style.clipPath = around(corners(player), [at.left, at.top])
    requestAnimationFrame(step)
  }
  step()
}
