/**
 * The screen side of the phone setup: the server's life with a screen (Kotlin:
 * `remember { SetupServer(...) }` + `DisposableEffect(Unit) { server.start(); onDispose { server.stop() } }`
 * + `remember { server.address }`) and the QR picture (`qrBitmap` drawn by `Image(..., FilterQuality.None)`).
 */
import { createContext, useContext, useEffect, useRef, useState } from 'react'
import { useConst } from '../kit/hooks'
import { px } from '../kit/stage'
import { platform } from '../platform'
import type { PhoneSetup } from '../platform/Platform'
import { qrGrid } from './Qr'
import { SetupServer, type PhoneForm } from './SetupServer'

/** The TV's phone-setup server. The workbench gives a fake one (#bench/login?qr=1). */
export const PhoneSetupContext = createContext<PhoneSetup | null>(platform.phoneSetup ?? null)

/**
 * Serves [form] to phones while the calling screen is shown. Gives the address to show under the QR
 * code; null when no phone can reach the TV (Android: no network address); undefined while the TV is
 * still starting its server (only on a TV that has one).
 */
export function useSetupServer(form: () => PhoneForm): string | null | undefined {
  const host = useContext(PhoneSetupContext)
  const server = useConst(() => new SetupServer(form(), host))
  const [address, setAddress] = useState<string | null | undefined>(host === null ? null : undefined)
  useEffect(() => {
    let live = true
    server.start().then(
      (a) => live && setAddress(a),
      () => live && setAddress(null),
    )
    return () => {
      live = false
      server.stop()
    }
  }, [server])
  return address
}

/**
 * The QR code of [text] on its white card: Kotlin's
 * `Image(qr, contentDescription, Modifier.size(size).clip(RoundedCornerShape(corner)).background(Color.White).padding(padding), filterQuality = FilterQuality.None)`.
 * The code is drawn one canvas pixel per module and scaled without smoothing, as Android scales the
 * bitmap, so the modules have the same uneven widths in both apps.
 */
export function QrCode(p: { text: string; size: number; padding: number; corner: number; contentDescription?: string }): JSX.Element {
  const canvas = useRef<HTMLCanvasElement | null>(null)
  const grid = useConst(() => ({ text: '', rows: [] as boolean[][] }))
  if (grid.text !== p.text) {
    grid.text = p.text
    grid.rows = qrGrid(p.text)
  }
  const n = grid.rows.length
  useEffect(() => {
    const ctx = canvas.current?.getContext('2d')
    if (!ctx) return
    // Kotlin's qrBitmap: 0xFF0A0A24 for dark, white for light.
    ctx.fillStyle = '#FFFFFF'
    ctx.fillRect(0, 0, n, n)
    ctx.fillStyle = '#0A0A24'
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (grid.rows[y]![x]) ctx.fillRect(x, y, 1, 1)
  }, [p.text, n, grid])
  const inner = p.size - 2 * p.padding
  return (
    <div
      role="img"
      aria-label={p.contentDescription}
      data-qr={p.text}
      style={{
        width: px(p.size),
        height: px(p.size),
        borderRadius: px(p.corner),
        background: '#FFFFFF',
        padding: px(p.padding),
        boxSizing: 'border-box',
        flexShrink: 0,
        overflow: 'hidden',
      }}
    >
      <canvas ref={canvas} width={n} height={n} style={{ display: 'block', width: px(inner), height: px(inner), imageRendering: 'pixelated' }} />
    </div>
  )
}
