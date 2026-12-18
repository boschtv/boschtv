// Stand-in check: runs the hello page in headless Google Chrome (NOT a webOS engine) and saves
// proof/chrome-reference-*.png and proof/chrome-reference-results.json. Needs the demo provider (8089)
// and scripts/samples.sh (8123) running. Usage: node scripts/proof-chrome.mjs [folder] [outPrefix]
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const here = path.dirname(fileURLToPath(import.meta.url));
const dir = path.resolve(process.argv[2] || path.join(here, '../hello'));
const prefix = path.resolve(process.argv[3] || path.join(here, '../proof/chrome-reference'));
const chrome = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const port = 9333, profile = fs.mkdtempSync('/tmp/webos-proof-');
const p = spawn(chrome, ['--headless=new', '--remote-debugging-port=' + port, '--user-data-dir=' + profile, '--window-size=1920,1080', '--autoplay-policy=no-user-gesture-required', '--no-first-run', 'about:blank'], { stdio: 'ignore' });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let list;
for (let i = 0; i < 50 && !list; i++) { await sleep(200); try { list = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json(); } catch (e) { /* not up yet */ } }
const ws = new WebSocket(list.find((t) => t.type === 'page').webSocketDebuggerUrl);
await new Promise((r) => (ws.onopen = r));
let id = 0; const wait = {};
ws.onmessage = (m) => { const d = JSON.parse(m.data); if (wait[d.id]) { wait[d.id](d.result || d.error); } };
const call = (method, params = {}) => new Promise((r) => { wait[++id] = r; ws.send(JSON.stringify({ id, method, params })); });
const evalJs = async (e) => (await call('Runtime.evaluate', { expression: e, returnByValue: true })).result?.value;
await call('Emulation.setDeviceMetricsOverride', { width: 1920, height: 1080, deviceScaleFactor: 1, mobile: false });
await call('Page.enable');
await call('Page.navigate', { url: 'file://' + dir + '/index.html?auto=1' });
for (let i = 0; i < 150; i++) {
  await sleep(1000);
  if (await evalJs('!!(window.__done && window.__done.all)')) { break; }
  if (i % 10 === 0) { console.log(i, JSON.stringify(await evalJs("window.__done"))); }
}
// press some keys for the key log, then screenshot
for (const k of [[39, 'ArrowRight'], [40, 'ArrowDown'], [13, 'Enter']]) {
  await call('Input.dispatchKeyEvent', { type: 'keyDown', windowsVirtualKeyCode: k[0], key: k[1] });
  await call('Input.dispatchKeyEvent', { type: 'keyUp', windowsVirtualKeyCode: k[0], key: k[1] });
}
await evalJs('document.getElementById("vid").currentTime=1;document.getElementById("vid").play()');
await sleep(800);
const shot = await call('Page.captureScreenshot', { format: 'png' });
fs.writeFileSync(prefix + '.png', Buffer.from(shot.data, 'base64'));
fs.writeFileSync(prefix + '-results.json', JSON.stringify(await evalJs('window.__results'), null, 2));
console.log('saved', prefix);
ws.close(); p.kill(); await sleep(500); fs.rmSync(profile, { recursive: true, force: true });
process.exit(0);
