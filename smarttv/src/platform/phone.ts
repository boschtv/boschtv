import type { Platform } from './Platform'
import { web } from './web'

/**
 * The phone app (src/phone/): its own screens, made for touch, on the same data, player and texts as the TV
 * app. For now it runs as a page, in a phone's browser or in a desktop browser at phone size while developing,
 * and reaches providers the way the browser build does (the development proxy). In the app shell for phones
 * (later) the shell's own connections take that over. No remote and no keys: a phone is touched.
 */
export const phone: Platform = {
  ...web,
  name: 'phone',
  keys: {},

  async device() {
    return { model: 'Phone', os: navigator.userAgent, uhd: false, hdr: false }
  },

  holdSideways(on) {
    // A page may only lock the screen's turn while it fills the screen (Android's Chrome, as YouTube's site
    // does). An iPhone's browser can do neither: there the phone is turned by hand.
    const doc = document.documentElement
    const turn = screen.orientation as ScreenOrientation & { lock?: (to: string) => Promise<void> }
    const quiet = (p: Promise<unknown> | undefined) => void p?.catch(() => {})
    if (on) {
      if (document.fullscreenElement || !doc.requestFullscreen) quiet(turn?.lock?.('landscape'))
      else quiet(doc.requestFullscreen({ navigationUI: 'hide' }).then(() => turn?.lock?.('landscape')))
    } else {
      try {
        turn?.unlock()
      } catch {
        // Nothing was locked.
      }
      if (document.fullscreenElement) quiet(document.exitFullscreen())
    }
  },
}
