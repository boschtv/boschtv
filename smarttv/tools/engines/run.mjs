#!/usr/bin/env node
// Run a page in an old Chromium inside Docker and collect console, screenshot and window.__probe.
//
//   node run.mjs <chromium-major> <url> [--keys "DOWN,DOWN,RIGHT,OK,BACK"] [--wait ms] [--out dir]
//                [--keep] [--probe-timeout ms]
//
// Uses the chromedriver inside the selenoid/chrome image (or boschtv-engine:<major>) over the
// WebDriver protocol with Node's built-in fetch. Old chromedrivers speak the JSON wire protocol,
// new ones speak W3C: both are handled. No npm dependencies.
import { spawnSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

const args = process.argv.slice(2);
const flag = (name, def) => { const i = args.indexOf(name); if (i < 0) return def; const v = args[i + 1]; args.splice(i, 2); return v; };
const keepFlag = args.includes('--keep'); if (keepFlag) args.splice(args.indexOf('--keep'), 1);
const keysArg = flag('--keys', '');
const waitMs = Number(flag('--wait', '3000'));
const probeTimeout = Number(flag('--probe-timeout', '60000'));
const outDir = resolve(flag('--out', `out/${args[0] || 'x'}`));
const [major, urlArg] = args;
if (!major || !urlArg) {
  console.error('usage: node run.mjs <chromium-major> <url> [--keys "DOWN,OK,BACK"] [--wait ms] [--out dir]');
  process.exit(2);
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const docker = (...a) => spawnSync('docker', a, { encoding: 'utf8' });

// Image: our own build when it exists, else the selenoid image.
function pickImage() {
  const own = `boschtv-engine:${major}`;
  if (docker('image', 'inspect', own).status === 0) return own;
  return `selenoid/chrome:${major}.0`;
}
const image = pickImage();
if (docker('image', 'inspect', image).status !== 0) {
  console.error(`image ${image} is not on this machine (docker pull --platform linux/amd64 ${image})`);
  process.exit(2);
}

// Pages on this Mac are reached from the container as host.docker.internal.
const url = urlArg.replace(/^(https?:\/\/)(localhost|127\.0\.0\.1|\[::1\])/i, '$1host.docker.internal');

// Key names -> WebDriver key codepoints. Chromedriver turns these into real key events
// with the usual keyCodes: left 37, up 38, right 39, down 40, enter 13, backspace 8.
const KEYS = {
  LEFT: '\uE012', UP: '\uE013', RIGHT: '\uE014', DOWN: '\uE015', OK: '\uE007', ENTER: '\uE007',
  BACK: '\uE003', BACKSPACE: '\uE003', ESCAPE: '\uE00C', SPACE: '\uE00D',
};

const name = `boschtv-engine-${major}`;
let started = false;
async function cleanup() {
  if (started && !keepFlag) { docker('rm', '-f', name); started = false; }
}
process.on('SIGINT', async () => { await cleanup(); process.exit(130); });
process.on('SIGTERM', async () => { await cleanup(); process.exit(143); });

mkdirSync(outDir, { recursive: true });
const result = { engine: major, image, url: urlArg, ok: false };

try {
  docker('rm', '-f', name); // only our own leftover of the same name
  const run = docker('run', '-d', '--rm', '--platform', 'linux/amd64', '--name', name,
    '--label', 'boschtv-engine=1', '--shm-size=1g', '--add-host', 'host.docker.internal:host-gateway',
    '-p', '127.0.0.1::4444', image);
  if (run.status !== 0) throw new Error('docker run failed: ' + run.stderr);
  started = true;
  const portLine = docker('port', name, '4444/tcp').stdout.trim().split('\n')[0];
  const port = portLine.split(':').pop();
  const base = `http://127.0.0.1:${port}`;

  // Wait for chromedriver (slow under emulation).
  let up = false;
  for (let i = 0; i < 150 && !up; i++) {
    try { const r = await fetch(base + '/status', { signal: AbortSignal.timeout(3000) }); up = r.ok; } catch {}
    if (!up) await sleep(1000);
  }
  if (!up) throw new Error('chromedriver did not start');

  async function call(method, path, body) {
    const r = await fetch(base + path, {
      method, headers: { 'content-type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(120000),
    });
    const text = await r.text();
    let j; try { j = JSON.parse(text); } catch { j = { raw: text }; }
    if (!r.ok || (j.status !== undefined && j.status !== 0)) {
      const msg = (j.value && (j.value.message || j.value.error)) || j.raw || text;
      throw new Error(`${method} ${path}: ${String(msg).slice(0, 300)}`);
    }
    return j;
  }

  // Treat the served page as a secure context (a TV app page from file:// or https is one).
  const origin = new URL(url).origin;
  const chromeArgs = [`--unsafely-treat-insecure-origin-as-secure=${origin}`, '--no-sandbox', '--window-size=1920,1080', '--window-position=0,0', '--kiosk',
    '--autoplay-policy=no-user-gesture-required', '--disable-infobars', '--no-first-run',
    '--allow-running-insecure-content', '--ignore-certificate-errors'];
  // Two capability sets: the legacy one (old drivers) and the W3C one (drivers 75+ use it
  // when present). The W3C set may only contain standard and vendor-prefixed names.
  const legacy = { browserName: 'chrome', loggingPrefs: { browser: 'ALL' }, chromeOptions: { args: chromeArgs } };
  const w3cCaps = { browserName: 'chrome', 'goog:loggingPrefs': { browser: 'ALL' }, 'goog:chromeOptions': { args: chromeArgs } };
  const created = await call('POST', '/session', { desiredCapabilities: legacy, capabilities: { alwaysMatch: w3cCaps } });
  const w3c = !!(created.value && created.value.capabilities);
  const sid = created.sessionId || (created.value && created.value.sessionId);
  result.protocol = w3c ? 'w3c' : 'jsonwire';
  const s = `/session/${sid}`;
  const caps2 = (created.value && (created.value.capabilities || created.value)) || {};
  result.browserVersion = caps2.browserVersion || caps2.version || null;
  result.chromedriver = (caps2.chrome && caps2.chrome.chromedriverVersion) || null;

  const exec = async (script, a = []) => (await call('POST', `${s}/execute${w3c ? '/sync' : ''}`, { script, args: a })).value;
  const quiet = async (f) => { try { return await f(); } catch (e) { return undefined; } };

  // 1920x1080 window.
  await quiet(() => call('POST', `${s}/window${w3c ? '/rect' : '/current/size'}`, w3c ? { x: 0, y: 0, width: 1920, height: 1080 } : { width: 1920, height: 1080 }));
  // Browser chrome and window frame take some pixels: grow the window until the page area is 1920x1080.
  for (let i = 0; i < 2; i++) {
    const m = await quiet(() => exec('return [window.outerWidth - window.innerWidth, window.outerHeight - window.innerHeight]'));
    if (!m) break;
    await quiet(() => call('POST', `${s}/window${w3c ? '/rect' : '/current/size'}`, w3c ? { x: 0, y: 0, width: 1920 + m[0], height: 1080 + m[1] } : { width: 1920 + m[0], height: 1080 + m[1] }));
  }
  await quiet(() => call('POST', `${s}/timeouts`, w3c ? { pageLoad: 120000, script: 60000 } : { type: 'page load', ms: 120000 }));
  await quiet(() => call('POST', `${s}/timeouts`, { type: 'script', ms: 60000 }));

  // Catch uncaught errors even when the logs miss them. Installed after load, so it only
  // helps for later events; load-time errors come from the browser log.
  await call('POST', `${s}/url`, { url });
  await quiet(() => exec(`if (!window.__runErrs) { window.__runErrs = []; window.addEventListener('error', function (e) { window.__runErrs.push(String(e.message) + ' @' + e.filename + ':' + e.lineno); }); window.addEventListener('unhandledrejection', function (e) { window.__runErrs.push('unhandledrejection: ' + String(e.reason)); }); }`));
  await sleep(waitMs);

  // Wait for the page's own probe to finish when it announces one.
  const hasProbe = await quiet(() => exec('return typeof window.__probe !== "undefined"'));
  if (hasProbe) {
    const t0 = Date.now();
    while (Date.now() - t0 < probeTimeout) {
      if (await quiet(() => exec('return window.__probeDone === true'))) break;
      await sleep(1000);
    }
  }

  // Keys: real key events, one by one.
  const sendKey = async (ch) => {
    if (w3c) {
      await call('POST', `${s}/actions`, { actions: [{ type: 'key', id: 'kbd', actions: [{ type: 'keyDown', value: ch }, { type: 'keyUp', value: ch }] }] });
      await quiet(() => call('DELETE', `${s}/actions`));
    } else {
      await call('POST', `${s}/keys`, { value: [ch] });
    }
  };
  const pressed = [];
  for (const k of keysArg.split(',').map((x) => x.trim()).filter(Boolean)) {
    const ch = KEYS[k.toUpperCase()] || (k.length === 1 ? k : null);
    if (!ch) { pressed.push({ key: k, error: 'unknown key name' }); continue; }
    try { await sendKey(ch); pressed.push({ key: k }); } catch (e) { pressed.push({ key: k, error: e.message }); }
    await sleep(400);
  }
  result.keys = pressed;
  if (pressed.length) await sleep(1000);

  // Console messages and errors.
  const logRaw = await quiet(async () => (await call('POST', `${s}${w3c ? '/se' : ''}/log`, { type: 'browser' })).value);
  const logs = (logRaw || []).map((l) => ({ level: l.level, source: l.source, time: l.timestamp, message: l.message }));
  const runErrs = (await quiet(() => exec('return window.__runErrs || []'))) || [];
  const pageErrs = (await quiet(() => exec('return window.__probeErrors || []'))) || [];
  writeFileSync(`${outDir}/console.json`, JSON.stringify({ engine: major, image, messages: logs, uncaught: runErrs, pageErrors: pageErrs }, null, 2));

  const probe = await quiet(() => exec('try { return JSON.parse(JSON.stringify(window.__probe === undefined ? null : window.__probe)); } catch (e) { return null; }'));
  if (probe) writeFileSync(`${outDir}/probe.json`, JSON.stringify(probe, null, 2));

  const shot = await call('GET', `${s}/screenshot`);
  writeFileSync(`${outDir}/screen.png`, Buffer.from(shot.value, 'base64'));

  result.userAgent = await quiet(() => exec('return navigator.userAgent'));
  result.viewport = await quiet(() => exec('return [window.innerWidth, window.innerHeight, window.devicePixelRatio]'));
  result.consoleMessages = logs.length;
  result.severe = logs.filter((l) => l.level === 'SEVERE').length;
  result.hasProbe = !!probe;
  result.ok = true;
  await quiet(() => call('DELETE', s));
} catch (e) {
  result.error = String(e && e.message || e);
  const logs = docker('logs', '--tail', '15', name);
  result.containerLog = (logs.stdout + logs.stderr).slice(-800);
} finally {
  await cleanup();
}
writeFileSync(`${outDir}/run.json`, JSON.stringify(result, null, 2));
console.log(JSON.stringify(result));
process.exit(result.ok ? 0 : 1);
