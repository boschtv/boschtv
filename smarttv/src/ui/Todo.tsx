/**
 * A screen that is not ported yet: says which one it is, so the rest of the app runs meanwhile.
 * This file goes away when the last screen is in.
 */
import type { CSSProperties } from 'react'
import { Ink } from './Theme'

const box: CSSProperties = {
  position: 'absolute',
  left: 0,
  top: 0,
  right: 0,
  bottom: 0,
  display: 'flex',
  flexDirection: 'column',
  alignItems: 'center',
  justifyContent: 'center',
  background: Ink.Bg,
  color: Ink.Muted,
}

export function Todo(p: { name: string; detail?: string }): JSX.Element {
  return (
    <div style={box} data-todo={p.name}>
      <span className="text-titleMedium">{p.name}</span>
      {p.detail ? <span className="text-labelMedium">{p.detail}</span> : null}
    </div>
  )
}
