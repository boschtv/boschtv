/**
 * #bench/live?channel=2001: the live player full screen, opened as Playback.live opens it.
 *   channel=2001     the channel (demo provider: 2001-2009)
 *   panel=guide      a panel at once ('guide' or 'channels', as from the Live TV page)
 *   ago=40           a programme that already aired, from catch-up: the one that was on this many minutes ago
 *   guide=full       first load the provider's whole guide (/xmltv.php), as the app does in the background
 *                    some time after the first sync. Without it the guide only has what each channel's own
 *                    listing gave, from an hour ago on (Epg.fetch), which is also what the reference
 *                    emulator's clean state has.
 * The live player opens over the bench's own empty screen; Back there leaves it.
 */
import type { Benches } from '../workbench'
import { Playback } from './Playback'

export const benches: Benches = {
  live: async (params, c) => {
    if (params.get('guide') === 'full') {
      await c.epg.fillAll(false)
      c.live.invalidate()
    }
    const channel = params.get('channel') !== null ? Number(params.get('channel')) : null
    const ago = params.get('ago')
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
