import { useId } from 'react'
import type { CSSProperties, ReactElement } from 'react'
import { alwaysSolid, drawables, symTable } from '../gen/icons'
import type { DrawableName, IconData, IconGradient, IconNode, IconPath, SymName } from '../gen/icons'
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

/** [paint]: names a colour that changes over the drawing, and keeps it for [Drawing] to say what it is. */
function node(n: IconNode, key: number, paint: (c: string | IconGradient | undefined) => string | undefined): ReactElement {
  if ('children' in n) return <g key={key} transform={n.transform}>{n.children.map((c, i) => node(c, i, paint))}</g>
  const p: IconPath = n
  return (
    <path key={key} d={p.d} fill={paint(p.fill)} fillOpacity={p.fillOpacity} fillRule={p.fillRule}
      stroke={paint(p.stroke)} strokeWidth={p.strokeWidth} strokeOpacity={p.strokeOpacity}
      strokeLinecap={p.strokeLinecap as 'butt' | 'round' | 'square' | undefined}
      strokeLinejoin={p.strokeLinejoin as 'miter' | 'round' | 'bevel' | undefined}
      strokeMiterlimit={p.strokeMiterlimit} />
  )
}

function Gradient({ id, g }: { id: string; g: IconGradient }) {
  const stops = g.stops.map((s, i) => <stop key={i} offset={s.offset} stopColor={s.colour} stopOpacity={s.opacity} />)
  return g.r !== undefined
    ? <radialGradient id={id} gradientUnits="userSpaceOnUse" cx={g.x} cy={g.y} r={g.r}>{stops}</radialGradient>
    : <linearGradient id={id} gradientUnits="userSpaceOnUse" x1={g.x} y1={g.y} x2={g.x2} y2={g.y2}>{stops}</linearGradient>
}

/** [crop]: fills the box its class gives it, like ContentScale.Crop, instead of taking a size. */
function Drawing({ icon, size, style, className, crop }: { icon: IconData; size?: number; style?: CSSProperties; className?: string; crop?: boolean }) {
  const own = useId().replace(/:/g, '')
  const gradients = new Map<string, { id: string; g: IconGradient }>()
  const paint = (c: string | IconGradient | undefined): string | undefined => {
    if (c === undefined || typeof c === 'string') return c
    const key = JSON.stringify(c)
    const known = gradients.get(key) ?? { id: `g${own}-${gradients.size}`, g: c }
    gradients.set(key, known)
    return `url(#${known.id})`
  }
  const paths = icon.children.map((c, i) => node(c, i, paint))
  const w = size ?? icon.width
  const h = size === undefined ? icon.height : (size * icon.height) / icon.width
  return (
    <svg className={className} viewBox={`0 0 ${icon.viewportWidth} ${icon.viewportHeight}`} width={crop ? '100%' : px(w)} height={crop ? '100%' : px(h)}
      preserveAspectRatio={crop ? 'xMidYMid slice' : undefined} aria-hidden="true" focusable="false"
      style={{ display: 'block', flexShrink: 0, ...style }}>
      {gradients.size > 0 ? <defs>{Array.from(gradients.values()).map((x) => <Gradient key={x.id} {...x} />)}</defs> : null}
      {paths}
    </svg>
  )
}

/** `Icon(sym.vector(filled), …)`: draws in the colour of the text around it. `size` in dp (24, like Android's default). */
export function SymIcon({ sym, filled = false, size = 24, style, className }: { sym: SymName; filled?: boolean; size?: number; style?: CSSProperties; className?: string }) {
  return <Drawing icon={vector(sym, filled)} size={size} style={style} className={className} />
}

/** A drawable by its resource name, such as the logo (`R.drawable.ic_logo`); its own colours stay. `size` in dp, or `crop` to fill its box. */
export function DrawableIcon({ name, size, style, className, crop }: { name: DrawableName; size?: number; style?: CSSProperties; className?: string; crop?: boolean }) {
  return <Drawing icon={drawables[name]} size={size} style={style} className={className} crop={crop} />
}
