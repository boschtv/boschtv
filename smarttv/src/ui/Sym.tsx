import type { CSSProperties, ReactElement } from 'react'
import { alwaysSolid, drawables, symTable } from '../gen/icons'
import type { DrawableName, IconData, IconNode, IconPath, SymName } from '../gen/icons'
import { px } from '../kit/stage'

/**
 * The app's icons: Google's Material Symbols (rounded), each in an outlined and a filled form. Outlined at
 * rest, filled where the remote is, so a focused button says so twice. The table of names and drawables is
 * read from ui/Sym.kt by `npm run gen`; another icon set later only changes Sym.kt and those drawables.
 */
export const Sym = Object.fromEntries(Object.keys(symTable).map((k) => [k, k])) as { readonly [K in SymName]: K }
export type Sym = SymName

/** Playing controls read best solid at all times: an outlined play button is an empty triangle. */
const solid: ReadonlySet<SymName> = new Set(alwaysSolid)

/** The icon's drawing: outlined, or `filled` (where the remote is, or a choice that is on). `Sym.vector(filled)` */
export function vector(sym: SymName, filled = false): IconData {
  const t = symTable[sym]
  return drawables[filled || solid.has(sym) ? t.filled : t.outline]
}

function node(n: IconNode, key: number): ReactElement {
  if ('children' in n) return <g key={key} transform={n.transform}>{n.children.map(node)}</g>
  const p: IconPath = n
  return (
    <path key={key} d={p.d} fill={p.fill} fillOpacity={p.fillOpacity} fillRule={p.fillRule}
      stroke={p.stroke} strokeWidth={p.strokeWidth} strokeOpacity={p.strokeOpacity}
      strokeLinecap={p.strokeLinecap as 'butt' | 'round' | 'square' | undefined}
      strokeLinejoin={p.strokeLinejoin as 'miter' | 'round' | 'bevel' | undefined}
      strokeMiterlimit={p.strokeMiterlimit} />
  )
}

function Drawing({ icon, size, style, className }: { icon: IconData; size?: number; style?: CSSProperties; className?: string }) {
  const w = size ?? icon.width
  const h = size === undefined ? icon.height : (size * icon.height) / icon.width
  return (
    <svg className={className} viewBox={`0 0 ${icon.viewportWidth} ${icon.viewportHeight}`} width={px(w)} height={px(h)}
      aria-hidden="true" focusable="false"
      style={{ display: 'block', flexShrink: 0, ...style }}>
      {icon.children.map(node)}
    </svg>
  )
}

/** `Icon(sym.vector(filled), …)`: draws in the colour of the text around it. `size` in dp (24, like Android's default). */
export function SymIcon({ sym, filled = false, size = 24, style, className }: { sym: SymName; filled?: boolean; size?: number; style?: CSSProperties; className?: string }) {
  return <Drawing icon={vector(sym, filled)} size={size} style={style} className={className} />
}

/** A drawable by its resource name, such as the logo (`R.drawable.ic_logo`); its own colours stay. `size` in dp. */
export function DrawableIcon({ name, size, style, className }: { name: DrawableName; size?: number; style?: CSSProperties; className?: string }) {
  return <Drawing icon={drawables[name]} size={size} style={style} className={className} />
}
