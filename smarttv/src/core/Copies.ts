import { maxByOrNull, minByOrNull } from '../kit/collections'
import type { FileInfo } from './FileInfo'

/**
 * One file the provider has for an episode. Providers list the same series several times (per language
 * category, per quality), each with its own files, often on different servers. [listing] is the series
 * id it came from; [kbps] is 0 when the provider does not say how heavy the file is.
 */
export class EpisodeCopy {
  constructor(
    readonly listing: number,
    readonly id: string,
    readonly container: string | null,
    readonly kbps: number,
    readonly file: FileInfo | null = null,
  ) {}

  copy(changes: { listing?: number; id?: string; container?: string | null; kbps?: number; file?: FileInfo | null }): EpisodeCopy {
    return new EpisodeCopy(
      changes.listing ?? this.listing,
      changes.id ?? this.id,
      changes.container !== undefined ? changes.container : this.container,
      changes.kbps ?? this.kbps,
      changes.file !== undefined ? changes.file : this.file,
    )
  }
}

export const Copies = {
  /**
   * What to play instead when [current] keeps stopping to load: the best-looking copy that is clearly
   * lighter (at most three quarters of its weight). A copy of unknown weight is a last resort, since it
   * may sit on a faster server. Nothing in [tried] is offered again, so this only ever steps down.
   */
  lighter(all: readonly EpisodeCopy[], current: EpisodeCopy, tried: ReadonlySet<string>): EpisodeCopy | null {
    const rest = all.filter((it) => it.id !== current.id && !tried.has(it.id))
    const known = rest.filter((it) => it.kbps > 0)
    // Int arithmetic: kbps * 3 / 4 is cut towards zero, and wraps at 32 bits like Kotlin's.
    const limit = Math.trunc(((current.kbps * 3) | 0) / 4)
    const pick = current.kbps > 0
      ? maxByOrNull(known.filter((it) => it.kbps <= limit), (it) => it.kbps)
      : minByOrNull(known, (it) => it.kbps)
    return pick ?? rest.find((it) => it.kbps === 0) ?? null
  },
}
