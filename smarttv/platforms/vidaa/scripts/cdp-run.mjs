// Opens a page in headless Chrome in real time, waits, then prints the page's #out report and saves a screenshot.
// Usage: node cdp-run.mjs <chrome> <profile-dir> <url> <user-agent> <wait-seconds> <screenshot.png> [relaxed]
import { spawn } from 'node:child_process';
import fs from 'node:fs';

const [chrome, profile, url, ua, wait, shot, relaxed] = process.argv.slice(2);
const port = 9228;
const args = [`--user-data-dir=${profile}`, `--remote-debugging-port=${port}`, '--headless=new', '--no-first-run',
  '--window-size=1920,1080', '--ignore-certificate-errors', '--autoplay-policy=no-user-gesture-required', `--user-agent=${ua}`, 'about:blank'];
if (relaxed) args.push('--disable-web-security', '--disable-site-isolation-trials');
const proc = spawn(chrome, args, { stdio: 'ignore' });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
try {
  let ws;
  for (let i = 0; i < 50 && !ws; i++) {
    try { const list = await (await fetch(`http://127.0.0.1:${port}/json`)).json(); ws = list.find((t) => t.type === 'page')?.webSocketDebuggerUrl; } catch { await sleep(200); }
  }
  const sock = new WebSocket(ws);
  await new Promise((r) => (sock.onopen = r));
  let id = 0; const waiting = {};
  sock.onmessage = (m) => { const d = JSON.parse(m.data); if (d.id && waiting[d.id]) waiting[d.id](d.result); };
  const call = (method, params = {}) => new Promise((r) => { const n = ++id; waiting[n] = r; sock.send(JSON.stringify({ id: n, method, params })); });
  await call('Emulation.setDeviceMetricsOverride', { width: 1920, height: 1080, deviceScaleFactor: 1, mobile: false });
  await call('Page.navigate', { url });
  await sleep(Number(wait) * 1000);
  const r = await call('Runtime.evaluate', { expression: "document.getElementById('out').textContent", returnByValue: true });
  console.log(r.result.value);
  const s = await call('Page.captureScreenshot', { format: 'png' });
  fs.writeFileSync(shot, Buffer.from(s.data, 'base64'));
  sock.close();
} finally { proc.kill(); }
