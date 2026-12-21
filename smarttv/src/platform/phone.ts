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
}
