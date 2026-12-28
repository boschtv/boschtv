// Keeps the real server running on this computer for the tests of the Google TV app:
//   SERVE=1 npx vitest run test/serve.test.ts          and in another window, from the top folder:
//   SYNC_TEST_URL=http://127.0.0.1:8799 ./gradlew :app:testDebugUnitTest --tests '*household.HouseholdTest*'
// Start it again after about five runs: a database takes in only so many new households a day.
import { createServer } from 'node:http'
import { connect } from 'node:net'
import { it } from 'vitest'
import { startServer } from './server'

it.skipIf(!process.env['SERVE'])('serves until it is stopped', async () => {
  const s = await startServer(3, { APP_KEYS: 'app-key-for-tests' })
  const own = await s.mf.ready
  createServer((q, a) => {
    const parts: Buffer[] = []
    q.on('data', (p: Buffer) => parts.push(p)).on('end', () => {
      s.raw(q.url!.replace('/v1/', ''), { method: 'POST', body: Buffer.concat(parts), headers: { 'content-type': 'text/plain' } })
        .then(async (r) => a.writeHead(r.status).end(await r.text()), () => a.writeHead(500).end())
    })
  }).on('upgrade', (q, theirs) => {
    // The household's room: passed on as it comes.
    const ours = connect(Number(own.port), own.hostname, () => {
      ours.write(`GET ${q.url} HTTP/1.1\r\n` + q.rawHeaders.map((h, i) => (i % 2 ? h + '\r\n' : h + ': ')).join('') + '\r\n')
      ours.pipe(theirs).pipe(ours)
    })
    ours.on('error', () => theirs.destroy())
    theirs.on('error', () => ours.destroy())
  }).listen(8799, '127.0.0.1')
  await new Promise(() => {})
}, 3_600_000)
