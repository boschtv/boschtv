// Drives the app inside a running webOS Simulator through Chromium's DevTools protocol, so a screenshot
// and key presses work with no visible screen (a locked Mac screen gives black pictures otherwise).
//
//   node scripts/cdp-sim.mjs [--port 9322] [--shot out.png] [--keys 39,39,13] [--eval "expression"]
//
// Start the Simulator with `bash scripts/inspect.sh` first. Needs Node 22 or newer (built-in WebSocket).

import { writeFileSync } from 'node:fs'

const arg = (name, fallback) => {
  const at = process.argv.indexOf('--' + name)
  return at >= 0 ? process.argv[at + 1] : fallback
}
const port = arg('port', '9322')
const targets = await (await fetch(`http://127.0.0.1:${port}/json`)).json()
// The Simulator has many pages of its own (remote control, settings); the app's page is the one that is not part of its asar.
const page = targets.find((t) => t.type === 'page' && !t.url.includes('app.asar'))
if (!page) throw new Error('The app page is not listed. Targets: ' + targets.map((t) => t.url).join(', '))

const ws = new WebSocket(page.webSocketDebuggerUrl)
await new Promise((resolve, reject) => {
  ws.onopen = resolve
  ws.onerror = reject
})
let next = 0
const waiting = new Map()
ws.onmessage = (m) => {
  const d = JSON.parse(m.data)
  if (d.id && waiting.has(d.id)) waiting.get(d.id)(d)
}
const send = (method, params = {}) =>
  new Promise((resolve, reject) => {
    const id = ++next
    waiting.set(id, (d) => (d.error ? reject(new Error(d.error.message)) : resolve(d.result)))
    ws.send(JSON.stringify({ id, method, params }))
  })

console.log('page:', page.title, page.url)
const expression = arg('eval')
if (expression) {
  const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true })
  console.log('eval:', JSON.stringify(r.result.value ?? r.exceptionDetails))
}
const keys = arg('keys')
if (keys) {
  for (const code of keys.split(',').map(Number)) {
    for (const type of ['keyDown', 'keyUp']) {
      await send('Input.dispatchKeyEvent', { type, windowsVirtualKeyCode: code, nativeVirtualKeyCode: code, key: String(code) })
    }
    await new Promise((r) => setTimeout(r, 150))
  }
  console.log('keys sent:', keys)
}
const shot = arg('shot')
if (shot) {
  // A page that is not on screen draws no frames: pretend it has focus and is visible, and ask the
  // renderer for the picture itself (fromSurface: false) instead of the window's surface.
  await send('Emulation.setFocusEmulationEnabled', { enabled: true }).catch(() => {})
  await send('Page.bringToFront').catch(() => {})
  const r = await Promise.race([
    send('Page.captureScreenshot', { format: 'png' }),
    new Promise((_, no) => setTimeout(() => no(new Error('captureScreenshot gave no answer in 15 s')), 15000)),
  ])
  writeFileSync(shot, Buffer.from(r.data, 'base64'))
  console.log('screenshot:', shot)
}
ws.close()
