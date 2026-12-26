/**
 * The pictures fetched ahead of the remote, a few at a time and the most useful first.
 *
 * Asked for all at once, they share the connection with the tiles on screen: on a slow one the posters you
 * look at then come in as late as the ones of a row you may never reach. So only [AT_ONCE] are on their way
 * at a time, and the next one is the one of the lowest [Ahead], of those the one asked for last (that is
 * where the remote is now), and of one step's pictures the first asked for. The pictures of tiles on screen
 * do not wait here: their image elements ask the browser themselves.
 */
export enum Ahead {
  /** The tile the ring is on or about to reach. */
  Now,
  /** The posters around it, and those of the rows next to it. */
  Near,
  /** The wide pictures around it. */
  Wide,
  /** Rows further away, and the page's large pictures. */
  Far,
}

const AT_ONCE = 6
/** A picture that never answers does not keep its place longer than this. */
const GIVE_UP_MS = 15_000

interface Job { url: string; ahead: Ahead; step: number; start: (ended: () => void) => void }

const waiting = new Map<string, Job>()
let running = 0
let step = 0
let stepOpen = false

/** What is asked for in one go is one step: the order within it is kept. */
function stepNow(): number {
  if (!stepOpen) {
    stepOpen = true
    step++
    void Promise.resolve().then(() => {
      stepOpen = false
      pump()
    })
  }
  return step
}

/** Runs [start] when it is [url]'s turn; [start] calls `ended` once the picture is in or has failed. */
export function queuePicture(url: string, ahead: Ahead, start: (ended: () => void) => void): void {
  // Again at the end: the order of this step.
  waiting.delete(url)
  waiting.set(url, { url, ahead, step: stepNow(), start })
}

/** [url] is asked for again: when it still waits, it takes the place it would get now. */
export function hurryPicture(url: string, ahead: Ahead): void {
  const job = waiting.get(url)
  if (!job) return
  queuePicture(url, job.step === step && stepOpen ? Math.min(job.ahead, ahead) : ahead, job.start)
}

function pump(): void {
  while (running < AT_ONCE && waiting.size > 0) {
    let best: Job | null = null
    waiting.forEach((j) => {
      if (best === null || j.ahead < best.ahead || (j.ahead === best.ahead && j.step > best.step)) best = j
    })
    const job = best as Job | null
    if (!job) return
    waiting.delete(job.url)
    running++
    let open = true
    const ended = () => {
      if (!open) return
      open = false
      clearTimeout(late)
      running--
      pump()
    }
    const late = setTimeout(ended, GIVE_UP_MS)
    job.start(ended)
  }
}
