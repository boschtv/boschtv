import type { Platform } from './Platform'
import { tizen } from './tizen'
import { vidaa } from './vidaa'
import { titanos } from './titanos'
import { desktop } from './desktop'
import { phone } from './phone'
import { web } from './web'
import { webos } from './webos'

// `__PLATFORM__` is fixed when the app is built, so a build only carries the code of its own platform:
// the other shells are never reached and the bundler leaves them out.
export const platform: Platform =
  __PLATFORM__ === 'webos' ? webos : __PLATFORM__ === 'tizen' ? tizen : __PLATFORM__ === 'vidaa' ? vidaa : __PLATFORM__ === 'titanos' ? titanos : __PLATFORM__ === 'desktop' ? desktop : __PLATFORM__ === 'phone' ? phone : web

export type { Device, Platform, SelfUpdate } from './Platform'
export { UpdateRefused } from './Platform'
