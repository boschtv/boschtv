/**
 * A title's page grows out of the poster that was tapped and, on the way back, shrinks into it, as an app does from
 * its icon: the page itself, as wide as the poster at first, with the poster over its top until the page's own
 * picture has taken its place.
 */

const IN_MS = 420
const OUT_MS = 300
const EASE = 'cubic-bezier(0.2, 0.85, 0.2, 1)'

const still = (): boolean => typeof Element.prototype.animate !== 'function' || matchMedia('(prefers-reduced-motion: reduce)').matches

/** Where [tile]'s picture is on the screen; null when it is not there to be seen. */
function placeOf(tile: HTMLElement): { box: DOMRect; src: string | null } | null {
  if (!tile.isConnected || tile.closest('[hidden]') !== null) return null
  const img = tile.querySelector('img')
  // A wide tile has words under its picture.
  const box = (img?.parentElement ?? tile).getBoundingClientRect()
  if (box.width < 20 || box.height < 20 || box.bottom < 40 || box.top > window.innerHeight - 40 || box.right < 20 || box.left > window.innerWidth - 20) return null
  return { box, src: img !== null && img.complete && img.naturalWidth > 0 ? img.currentSrc || img.src : null }
}

/** The page as small as [box] and the poster over it, and the page as it is. */
function steps(page: HTMLElement, box: DOMRect, src: string | null): { small: Keyframe; whole: Keyframe; cover: HTMLImageElement | null } {
  const { width, height } = page.getBoundingClientRect()
  const scale = box.width / (page.offsetWidth || width)
  const high = box.height / scale
  const cut = Math.max(0, (page.offsetHeight || height) - high)
  page.style.transformOrigin = '0 0'
  let cover: HTMLImageElement | null = null
  if (src !== null) {
    cover = document.createElement('img')
    cover.src = src
    cover.alt = ''
    cover.setAttribute('aria-hidden', 'true')
    cover.style.cssText = `position:absolute;left:0;top:0;width:100%;height:${high}px;object-fit:cover;z-index:60;pointer-events:none`
    page.appendChild(cover)
  }
  return {
    small: { transform: `translate(${box.left}px, ${box.top}px) scale(${scale})`, clipPath: `inset(0 0 ${cut}px 0 round ${8 / scale}px)` },
    whole: { transform: 'translate(0px, 0px) scale(1)', clipPath: 'inset(0 0 0px 0 round 0px)' },
    cover,
  }
}

/** [page] comes up out of [tile]; returns what ends that at once. */
export function growIn(page: HTMLElement, tile: HTMLElement): (() => void) | undefined {
  const at = still() ? null : placeOf(tile)
  if (at === null) return undefined
  page.setAttribute('data-grows', '')
  const { small, whole, cover } = steps(page, at.box, at.src)
  const grow = page.animate([small, whole], { duration: IN_MS, easing: EASE })
  cover?.animate([{ opacity: 1 }, { opacity: 1, offset: 0.25 }, { opacity: 0 }], { duration: IN_MS * 0.8, easing: 'ease-out', fill: 'forwards' })
  const end = () => {
    cover?.remove()
    page.style.transformOrigin = ''
  }
  grow.onfinish = end
  return () => {
    grow.cancel()
    end()
  }
}

/** [page] goes back into [tile]; [gone]: it has. It slides out instead (Shell.module.css) when the tile is not in sight. */
export function shrinkOut(page: HTMLElement, tile: HTMLElement, gone: () => void): (() => void) | undefined {
  // A finger slid it out already (gestures.ts): it stays out.
  const at = still() || page.hasAttribute('data-out') ? null : placeOf(tile)
  if (at === null) {
    page.removeAttribute('data-grows')
    return undefined
  }
  page.setAttribute('data-grows', '')
  const { small, whole, cover } = steps(page, at.box, at.src)
  const shrink = page.animate([whole, small], { duration: OUT_MS, easing: 'cubic-bezier(0.3, 0, 0.2, 1)', fill: 'forwards' })
  cover?.animate([{ opacity: 0 }, { opacity: 1, offset: 0.7 }, { opacity: 1 }], { duration: OUT_MS, easing: 'ease-out', fill: 'forwards' })
  // Also when the phone drops the animation (the app was left).
  const timer = setTimeout(gone, OUT_MS + 120)
  shrink.onfinish = gone
  return () => {
    clearTimeout(timer)
    shrink.onfinish = null
    cover?.remove()
  }
}
