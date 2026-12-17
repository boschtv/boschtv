/**
 * #bench/clip?channel=2001&ago=120: a clip from the demo provider's catch-up, as Replays would open it.
 * It works out the window the way LiveSession.clipSources does for a moment `ago` seconds ago, asks
 * ClipFetch.resolve for the address, and opens ClipActivity with it.
 */
import { startActivity } from '../kit/activity'
import type { Benches } from '../workbench'
import { ClipActivity } from './ClipActivity'
import { ClipFetch, ClipTries } from './ClipFetch'

export const benches: Benches = {
  clip: async (params, c) => {
    const channel = (await c.live.snapshot()).of(Number(params.get('channel') ?? 2001))
    if (!channel) throw new Error('no such channel')
    const at = Date.now() - Number(params.get('ago') ?? 120) * 1000
    const sources = await c.liveSession.clipSources(at, channel)
    if (sources.length === 0) throw new Error('no catch-up for that moment')
    let play: { url: string; from: number; to: number } | null = null
    await new ClipTries().first(sources, async (src) => {
      play = await ClipFetch.resolve(c.http, src.url, src.from, src.to)
      return play !== null
    })
    if (play === null) throw new Error('the provider has no clip for that moment')
    const got: { url: string; from: number; to: number } = play
    // After the workbench has put its own (empty) activity down, or this one would lie under it.
    setTimeout(() => startActivity(ClipActivity, { file: got.url, label: params.get('label') ?? "⚽ 23' Bakker · Heracles 1–0 Ajax", fromMs: got.from, toMs: got.to }), 0)
    return null
  },
}
