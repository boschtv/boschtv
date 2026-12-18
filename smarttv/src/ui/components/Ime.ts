/**
 * What the TVs send around their on-screen keyboard, in one place for every text field (Login's Field, the
 * search keyboard's microphone key). Nothing of it could be tried on a real TV here; when a TV differs, this
 * is the place to fix.
 *  - Samsung Tizen: the keyboard's "Done" arrives as keydown 65376, "Cancel" as 65385; other IME keys are 229.
 *    A connected keyboard's Enter also gives 65376 and Escape 65385. The input must be blurred or the IME stays
 *    open. Tizen 6.0 on has no Cancel key but sends Back (10009) for it.
 *    https://developer.samsung.com/smarttv/develop/guides/user-interaction/keyboardime.html
 *  - LG webOS: Enter on the virtual keyboard is keydown 13, Back closes it with keydown 461 (both reach the
 *    page, other keys do not), and from webOS TV 3.0 `document` gets `keyboardStateChange` with
 *    `detail.visibility === false` when the keyboard goes away, however it went (the input keeps the browser's
 *    focus then, so it is blurred here).
 *    https://webostv.developer.lge.com/develop/guides/system-ui-visibility
 *  - Desktop Chrome (the tests): Enter is 13, Escape is 27 (Back).
 */
import { useEffect } from 'react'
import { Key, type KeyEvent } from '../../kit/keys'

export const IME_DONE = 65376
export const IME_CANCEL = 65385

/** Done / Enter on the keyboard (or OK on the remote while the field has the keyboard). */
export const isImeDone = (e: KeyEvent): boolean => e.key === Key.DPAD_CENTER || e.keyCode === IME_DONE

/** Cancel / Back on the keyboard. */
export const isImeCancel = (e: KeyEvent): boolean => e.key === Key.BACK || e.keyCode === IME_CANCEL

/** webOS: the keyboard went away (any way); the input would keep the browser's focus, so [onHidden] lets go of it. */
export function useKeyboardHidden(onHidden: () => void): void {
  useEffect(() => {
    const hidden = (e: Event) => {
      const detail = (e as CustomEvent<{ visibility?: boolean }>).detail
      if (detail && detail.visibility === false) onHidden()
    }
    document.addEventListener('keyboardStateChange', hidden)
    return () => document.removeEventListener('keyboardStateChange', hidden)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
}
