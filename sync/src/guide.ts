/**
 * The free TV guide of a country, passed on. The apps ask the site it comes from first, and come here only when they
 * cannot reach it.
 * It fetches these files and nothing else: what is sent is a country's code, never an address.
 */
import { Refusal, type Env } from './env'
import type { Body } from './input'

const SOURCE = 'https://epgshare01.online/epgshare01'

export async function guide(env: Env, body: Body): Promise<Response> {
  const { code, since } = body
  if (typeof code !== 'string' || !/^[A-Z]{2}[1-9]$/.test(code)) throw new Refusal(400, 'bad_request')
  if (since !== undefined && (typeof since !== 'number' || !(since > 0 && since < 8e15))) throw new Refusal(400, 'bad_request')
  const r = await fetch(`${env.GUIDES ?? SOURCE}/epg_ripper_${code}.xml.gz`, {
    headers: since === undefined ? {} : { 'If-Modified-Since': new Date(since).toUTCString() },
    redirect: 'manual',
    // Kept by Cloudflare for an hour, so the site is not asked by each device.
    cf: { cacheEverything: true, cacheTtlByStatus: { '200-299': 3600, '300-599': 0 } },
  })
  const headers = { 'Content-Type': 'application/octet-stream', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'Access-Control-Allow-Origin': '*' }
  if (r.status === 304) return new Response(null, { status: 304, headers })
  if (r.status !== 200) { await r.body?.cancel(); throw new Refusal(r.status === 404 ? 404 : 503, r.status === 404 ? 'guide_unknown' : 'busy') }
  return new Response(r.body, { headers })
}
