/** #bench/trailer?video=yUQM7H4Swgw&name=...: the trailer screen on its own (the demo catalog's first film has this id). */
import { startActivity } from '../kit/activity'
import type { Benches } from '../workbench'
import { TrailerActivity } from './TrailerActivity'

export const benches: Benches = {
  trailer: (params) => {
    // After the workbench has put its own (empty) activity down, or this one would lie under it.
    setTimeout(() => startActivity(TrailerActivity, { video: params.get('video') ?? 'yUQM7H4Swgw', name: params.get('name') ?? 'Big Buck Bunny', image: params.get('image') }), 0)
    return null
  },
}
