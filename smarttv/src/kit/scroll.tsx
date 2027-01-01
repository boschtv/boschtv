/**
 * Compose's `Column(Modifier.verticalScroll(rememberScrollState()))`: a column taller than its box.
 *
 * Compose brings the item the remote lands on into view by itself; a plain element does not, so this
 * does: just far enough to show the item, with [margin] dp to spare. For a long list, or one whose rows
 * are only built when they come near the screen, use a LazyColumn (kit/lazy) instead.
 *
 * It is a focus group, because in Compose everything that scrolls is one (`Modifier.scrollable` carries
 * a focus target that cannot take focus itself). That decides where the remote lands when it comes in
 * from outside: the whole column counts as one candidate first, as wide and as high as its box. So Down
 * from the Settings tab lands in the column under it ("Add a subscription") and not on the list of
 * subjects at the far left, which is nearer to the top but not under the tab.
 */
import { useCallback, useEffect, useRef, type CSSProperties, type ReactNode } from 'react'
import { focusEngine, type FocusProps } from './focus/engine'
import { useFocusGroup } from './focus/react'
import { DP, stageScale } from './stage'

const BOX: CSSProperties = { overflowY: 'auto', overflowX: 'hidden' }

export function VerticalScroll(p: { className?: string; style?: CSSProperties; margin?: number; pivot?: boolean; focus?: FocusProps; children?: ReactNode }): JSX.Element {
  const box = useRef<HTMLDivElement | null>(null)
  const group = useFocusGroup({ focus: p.focus })
  const groupRef = group.ref
  const setBox = useCallback(
    (el: HTMLDivElement | null) => {
      box.current = el
      groupRef(el)
    },
    [groupRef],
  )
  const margin = p.margin ?? 0
  const pivot = p.pivot === true
  useEffect(() => {
    return focusEngine.onMove((to) => {
      // Pointed at, not walked to: the item stays where it lies (see FocusEngine.holdsScroll).
      const el = box.current
      if (focusEngine.holdsScroll(el)) return
      const target = to?.element
      if (!el || !target || !el.contains(target)) return
      // Measured on the screen, where the stage may be drawn smaller or larger than it is laid out.
      const s = stageScale() || 1
      const r = el.getBoundingClientRect()
      const e = target.getBoundingClientRect()
      const m = margin * DP * s
      if (pivot) {
        // As a scrolling column on a TV with Android: the item at 30% from the top, or against the bottom when it is too tall for that.
        const at = Math.min(r.height * 0.3, Math.max(0, r.height - e.height))
        el.scrollTop += (e.top - r.top - at) / s
      } else if (e.top - m < r.top) el.scrollTop -= (r.top - (e.top - m)) / s
      else if (e.bottom + m > r.bottom) el.scrollTop += (e.bottom + m - r.bottom) / s
    })
  }, [margin, pivot])
  return (
    <div ref={setBox} className={p.className} style={p.style ? { ...BOX, ...p.style } : BOX}>
      <group.Provider>{p.children}</group.Provider>
    </div>
  )
}
