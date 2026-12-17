/**
 * ui/LiveHome.kt: the Live TV page.
 *
 * SKELETON: [LiveTvScreen] is here with its final props so the shell can show the tab. The page itself is
 * still to be ported into this file.
 */
import type { FocusRequester } from '../kit/focus/engine'
import { Todo } from './Todo'

export function LiveTvScreen(_p: { focus: FocusRequester; active: boolean; onDeep: (deep: boolean) => void }): JSX.Element {
  return <Todo name="LiveTvScreen" />
}
