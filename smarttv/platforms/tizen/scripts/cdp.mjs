#!/usr/bin/env node
// Tiny Chrome DevTools Protocol client (Node 22+ has a global WebSocket, no packages needed).
//   cdp.mjs eval  <port> '<js>'            run JS in the simulator window, print the result
//   cdp.mjs shot  <port> <file.png>        screenshot of the simulator window (works without macOS screen-recording permission)
//   cdp.mjs key   <port> <keyCode> [name]  send a key press to the window
const [cmd, port, arg, arg2] = process.argv.slice(2);
const targets = await (await fetch(`http://127.0.0.1:${port}/json`)).json();
const page = targets.find((t) => t.type === 'page');
const ws = new WebSocket(page.webSocketDebuggerUrl);
await new Promise((r) => (ws.onopen = r));
let id = 0; const pending = new Map();
ws.onmessage = (m) => { const d = JSON.parse(m.data); if (d.id && pending.has(d.id)) { pending.get(d.id)(d); pending.delete(d.id); } };
const send = (method, params = {}) => new Promise((res) => { const i = ++id; pending.set(i, res); ws.send(JSON.stringify({ id: i, method, params })); });
if (cmd === 'eval') {
  const r = await send('Runtime.evaluate', { expression: arg, returnByValue: true, awaitPromise: true });
  console.log(JSON.stringify(r.result.result.value ?? r.result, null, 1));
} else if (cmd === 'shot') {
  const r = await send('Page.captureScreenshot', { format: 'png' });
  (await import('node:fs')).writeFileSync(arg, Buffer.from(r.result.data, 'base64'));
  console.log('wrote', arg);
} else if (cmd === 'key') {
  const code = Number(arg);
  for (const type of ['rawKeyDown', 'keyUp']) await send('Input.dispatchKeyEvent', { type, windowsVirtualKeyCode: code, nativeVirtualKeyCode: code, key: arg2 || '' });
}
ws.close(); process.exit(0);
