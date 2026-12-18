#!/bin/bash
# FALLBACK when the Samsung TV Simulator will not start (see README): runs a folder in desktop Chrome at 1920x1080
# with web security off (as the simulator does) and writes a screenshot plus the page's result log.
# Usage: run-chrome-fallback.sh [folder] [out-prefix]   Needs the sample server: make-samples.sh
set -e
here="$(cd "$(dirname "$0")/.." && pwd)"
export NODE_EXTRA_CA_CERTS=/etc/ssl/cert.pem   # this Mac needs it for Node HTTPS
SRC="$(cd "${1:-$here/hello}" && pwd)"; OUT="${2:-$here/proof/chrome}"; PORT=9533
"$here/scripts/make-samples.sh" >/dev/null
/Applications/Google\ Chrome.app/Contents/MacOS/Google\ Chrome --headless=new --remote-debugging-port=$PORT \
  --user-data-dir="$here/.cache/chrome-profile" --window-size=1920,1080 --disable-web-security \
  --autoplay-policy=no-user-gesture-required "file://$SRC/index.html?auto" >/dev/null 2>&1 &
CP=$!; trap 'kill $CP 2>/dev/null' EXIT
sleep 45
node - "$PORT" "$OUT" <<'JS'
const [port, out] = process.argv.slice(2);
const t = (await (await fetch(`http://127.0.0.1:${port}/json`)).json()).find((x) => x.type === 'page');
const ws = new WebSocket(t.webSocketDebuggerUrl); await new Promise((r) => (ws.onopen = r));
let id = 0; const p = new Map();
ws.onmessage = (m) => { const d = JSON.parse(m.data); if (p.has(d.id)) { p.get(d.id)(d); p.delete(d.id); } };
const send = (method, params = {}) => new Promise((res) => { const i = ++id; p.set(i, res); ws.send(JSON.stringify({ id: i, method, params })); });
await send('Emulation.setDeviceMetricsOverride', { width: 1920, height: 1080, deviceScaleFactor: 1, mobile: false });
const log = await send('Runtime.evaluate', { expression: 'document.getElementById("out").textContent', returnByValue: true });
const fs = await import('node:fs');
fs.writeFileSync(out + '-log.txt', log.result.result.value);
const s = await send('Page.captureScreenshot', { format: 'png' });
fs.writeFileSync(out + '.png', Buffer.from(s.result.data, 'base64'));
console.log(log.result.result.value);
process.exit(0);
JS
