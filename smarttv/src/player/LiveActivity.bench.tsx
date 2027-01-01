/**
 * #bench/live?channel=2001: the live player full screen, opened as Playback.live opens it.
 *   channel=2001     the channel (demo provider: 2001-2009)
 *   panel=guide      a panel at once ('guide' or 'channels', as from the Live TV page)
 *   ago=40           a programme that already aired, from catch-up: the one that was on this many minutes ago
 *   match=1          a football match on now: on this channel, on two others, and perhaps on a third
 *   app=1            in the phone's build: over the phone's own app, with the phone's player
 *   guide=full       (every bench has it, see workbench.tsx) first load the provider's whole guide, as the
 *                    app does a minute after it opens. Without it the guide only has what each channel's
 *                    own listing gave, from an hour ago on (Epg.fetch).
 * The live player opens over the bench's own empty screen; Back there leaves it.
 */
import type { AppContainer } from '../App'
import { LiveSport } from '../data/sport/LiveSport'
import { EventState, Sport, SportEvent, Team } from '../data/sport/Model'
import type { Benches } from '../workbench'
import { Playback } from './Playback'

/** Harbour FC against Valley United, an hour on its way, on [channel] and three others of the demo provider. */
async function matchOn(c: AppContainer, channel: number): Promise<void> {
  const snap = await c.live.snapshot()
  const start = Date.now() - 3_600_000
  const end = start + 2 * 3_600_000
  const team = (id: string, name: string, score: number) => new Team(id, name, name, name.slice(0, 3).toUpperCase(), [], null, score)
  const event = new SportEvent('m1', Sport.SOCCER, 'ned.1', 'Eredivisie', start, end, EventState.LIVE, "60'", team('1', 'Harbour FC', 3), team('2', 'Valley United', 0))
  const on = (id: number, language: string, guess = false) => new LiveSport.Version(snap.of(id)!, language, start, end, guess)
  const match = new LiveSport.Match(event, [on(channel, 'nl'), on(2001, 'nl'), on(2006, 'en')], [], [on(2005, 'en', true)])
  c.sport.today = async () => [match]
  c.sport.onChannel = async (family) => (match.channelsNow(family).length > 0 ? match : null)
}

export const benches: Benches = {
  live: async (params, c) => {
    const channel = params.get('channel') !== null ? Number(params.get('channel')) : null
    const ago = params.get('ago')
    if (params.get('match') === '1' && channel !== null) await matchOn(c, channel)
    if (ago !== null && channel !== null) {
      const ch = (await c.live.snapshot()).of(channel)
      if (!ch) throw new Error('no such channel')
      const at = Date.now() - Number(ago) * 60_000
      const p = (await c.liveSession.schedule(ch, 4, at - 1)).find((it) => it.start <= at && it.stop > at)
      if (!p) throw new Error('no programme then')
      Playback.liveReplay(channel, p.start)
      return null
    }
    Playback.live(channel, params.get('panel'))
    return null
  },
}
