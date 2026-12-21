/**
 * A computer's mouse over a player (the desktop app; FocusEngine.mouse is 'computer'). Moving it brings
 * the controls, as a key does. A click on the picture, not on one of the buttons, pauses or plays. A
 * double click on it fills the screen or gives it back. While the controls are away the arrow goes too,
 * so it does not sit on the film. On a TV none of this is on: its remote's pointer works as before.
 *
 * A finger on a phone ('touch') works as in the phone apps of the big streaming services: a tap on the
 * picture brings the controls, and a tap beside them while they are there puts them away. Pausing is
 * the play button's job, so a tap meant to see the time never stops the film.
 */
import type { CSSProperties, MouseEvent } from 'react'
import { focusEngine } from '../kit/focus/engine'
import { platform } from '../platform'

export interface PlayerMouse {
  onMouseMove?: (e: MouseEvent) => void
  onClick?: (e: MouseEvent) => void
  onDoubleClick?: (e: MouseEvent) => void
  style?: CSSProperties
}

/** Whether the last click went to one of the player's buttons (its double click is theirs too). */
let clickTaken = false

/** Props for a player's outer element. [shown]: the controls are on screen. */
export function playerMouse(shown: boolean, on: { moved: () => void; clicked: () => void; hide: () => void }): PlayerMouse {
  if (focusEngine.mouse === 'touch') {
    return {
      onClick: (e) => {
        // A tap on one of the buttons is theirs (kit/focus/react.tsx marks it).
        if (e.defaultPrevented) return
        if (shown) on.hide()
        else on.moved()
      },
    }
  }
  if (focusEngine.mouse !== 'computer') return {}
  return {
    onMouseMove: (e) => {
      // Told to the engine first (the page hears of it later): a pointer that sleeps because keys are in
      // use wakes only when it is really moved, not at a tremble of the hand.
      focusEngine.pointerMoved(e.screenX, e.screenY)
      if (focusEngine.pointerAwake) on.moved()
    },
    onClick: (e) => {
      // A click on a button is marked as taken (kit/focus/react.tsx).
      clickTaken = e.defaultPrevented
      if (!clickTaken) on.clicked()
    },
    onDoubleClick: () => {
      if (!clickTaken) platform.toggleFullScreen?.()
    },
    style: shown ? undefined : { cursor: 'none' },
  }
}
