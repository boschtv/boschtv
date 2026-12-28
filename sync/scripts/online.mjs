// Puts the server online on your own Cloudflare account: finds or makes the ten databases, brings their tables up to
// date, deploys. Safe to run again, from any computer: it never removes anything. README.md, "Your own server".
import { execFile } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'

const DATABASES = 10
const here = fileURLToPath(new URL('..', import.meta.url))
const env = { ...process.env, CI: '1', WRANGLER_SEND_METRICS: 'false' }
for (const k of ['CLOUDFLARE_ACCOUNT_ID', 'CLOUDFLARE_API_TOKEN', 'SYNC_APP_KEY']) if (!env[k]) { console.error(`${k} is not set (README.md, "Your own server").`); process.exit(1) }
if (!env.SYNC_APP_KEY.split(',').every((k) => /^[\w-]{43}$/.test(k))) { console.error('SYNC_APP_KEY has to be 32 random bytes as base64url (README.md).'); process.exit(1) }
// Node on a Mac does not always know the system's certificates.
if (!env.NODE_EXTRA_CA_CERTS && existsSync('/etc/ssl/cert.pem')) env.NODE_EXTRA_CA_CERTS = '/etc/ssl/cert.pem'

const run = promisify(execFile)
async function wrangler(...args) {
  try {
    return (await run(process.execPath, [here + 'node_modules/wrangler/bin/wrangler.js', ...args], { cwd: here, env, maxBuffer: 1 << 24 })).stdout
  } catch (e) {
    console.error(`"wrangler ${args.join(' ')}" failed:\n${e.stdout ?? ''}${e.stderr ?? e.message}`)
    process.exit(1)
  }
}
/** A few at a time: quicker than one by one, and gentle on the computer and on Cloudflare. */
async function each(all, work) {
  const queue = [...all]
  await Promise.all([1, 2, 3, 4].map(async () => { for (let x; (x = queue.shift()) !== undefined;) await work(x) }))
}
const list = async () => new Map(JSON.parse(await wrangler('d1', 'list', '--json')).map((d) => [d.name, d.uuid]))

const names = Array.from({ length: DATABASES }, (_, i) => `boschtv-sync-${i + 1}`)
let there = await list()
await each(names.filter((n) => !there.has(n)), async (name) => { await wrangler('d1', 'create', name, '--location', 'weur'); console.log(`Made ${name}`) })
there = await list()
const missing = names.filter((n) => !there.get(n))
if (missing.length) { console.error(`Still missing: ${missing.join(', ')}`); process.exit(1) }

const config = JSON.parse(readFileSync(here + 'wrangler.jsonc', 'utf8').replace(/^\s*\/\/.*$/gm, ''))
config.d1_databases = names.map((name, i) => ({ binding: `DB${i + 1}`, database_name: name, database_id: there.get(name), migrations_dir: 'migrations' }))
writeFileSync(here + 'wrangler.local.jsonc', JSON.stringify(config, null, 2) + '\n')

// The tables first: the server may only meet databases that are ready for it.
await each(config.d1_databases, async (d) => {
  await wrangler('d1', 'migrations', 'apply', d.binding, '--remote', '-c', 'wrangler.local.jsonc')
  console.log(`${d.database_name}: tables up to date`)
})
// Together with the code, so the server is never online without its key; through a file only this user can read.
const dir = mkdtempSync(join(tmpdir(), 'boschtv-sync-'))
process.on('exit', () => rmSync(dir, { recursive: true, force: true }))
writeFileSync(join(dir, 'secrets.json'), JSON.stringify({ APP_KEYS: env.SYNC_APP_KEY }), { mode: 0o600 })
console.log(await wrangler('deploy', '-c', 'wrangler.local.jsonc', '--secrets-file', join(dir, 'secrets.json')))
