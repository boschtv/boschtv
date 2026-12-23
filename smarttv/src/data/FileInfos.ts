import { FileInfo } from '../core/FileInfo'
import { toIntOrNull } from '../kit/strings'
import { MemoryStorage, keysWith, type KeyValueStorage } from './Prefs'

/**
 * What is remembered of one of the provider's files. [info]: null when nothing is known. [asked]: the provider has
 * said what it knows, so it is not asked again. [played]: the player has seen the picture itself, which beats the
 * provider's word.
 */
export class KnownFile {
  constructor(
    readonly info: FileInfo | null,
    readonly asked: boolean = false,
    readonly played: boolean = false,
  ) {}

  static readonly NOTHING = new KnownFile(null)

  /** The provider's answer; null when it has nothing to say about this file. */
  told(said: FileInfo | null): KnownFile {
    const info = this.info
    let now: FileInfo | null
    if (said === null || info === null) now = info ?? said
    else {
      const kbps = said.kbps > 0 ? said.kbps : info.kbps
      now = this.played
        ? new FileInfo(info.width, info.height, info.codec ?? said.codec, info.hdr ?? said.hdr, kbps)
        : new FileInfo(said.width, said.height, said.codec, said.hdr, kbps)
    }
    return new KnownFile(now, true, this.played)
  }

  /** What the player saw. Its weight, worked out from the file's size, only counts when the provider gave none. */
  seen(f: FileInfo): KnownFile {
    const info = this.info
    const kbps = info !== null && info.kbps > 0 ? info.kbps : f.kbps
    return new KnownFile(new FileInfo(f.width, f.height, f.codec ?? info?.codec ?? null, f.hdr ?? info?.hdr ?? null, kbps), this.asked, true)
  }

  /** "1920;800;HEVC;HDR10;4500;ap" */
  saved(): string {
    const f = this.info
    return [f?.width ?? 0, f?.height ?? 0, f?.codec ?? '', f?.hdr ?? '', f?.kbps ?? 0, (this.asked ? 'a' : '') + (this.played ? 'p' : '')].join(';')
  }

  static read(s: string | null): KnownFile {
    const p = s === null ? [] : s.split(';')
    if (p.length !== 6) return KnownFile.NOTHING
    const [w, h, codec, hdr, kbps, how] = p as [string, string, string, string, string, string]
    const f = new FileInfo(toIntOrNull(w) ?? 0, toIntOrNull(h) ?? 0, codec === '' ? null : codec, hdr === '' ? null : hdr, toIntOrNull(kbps) ?? 0)
    return new KnownFile(f.describe() !== '' ? f : null, how.indexOf('a') >= 0, how.indexOf('p') >= 0)
  }
}

const KEEP = 3000

/**
 * The files of one subscription that something is known about, so that a film's versions have their names at once
 * the next time. A film's file is "m:<stream>", a series' listing "s:<listing>": its episodes are mostly alike, so
 * what one of them is will do until the episode itself is known. Files number from one provider to the next, hence
 * a store for each subscription.
 */
export class FileInfos {
  private readonly prefix: string
  /** How many there are; counting reads the whole storage, so it is done once, when the first is added. */
  private count: number | null = null

  constructor(
    private readonly storage: KeyValueStorage = new MemoryStorage(),
    subscription: number = 0,
  ) {
    this.prefix = `boschtv.file_info_${subscription}.`
  }

  static film(stream: number): string {
    return 'm:' + stream
  }

  static series(listing: number): string {
    return 's:' + listing
  }

  get(key: string): KnownFile {
    return KnownFile.read(this.storage.getItem(this.prefix + key))
  }

  change(key: string, by: (it: KnownFile) => KnownFile): void {
    const old = this.storage.getItem(this.prefix + key)
    const now = by(KnownFile.read(old)).saved()
    if (now === old) return
    try {
      this.storage.setItem(this.prefix + key, now)
    } catch (_e) {
      return // The storage is full: asked again the next time.
    }
    if (old !== null) return
    this.count = this.count === null ? keysWith(this.storage, this.prefix).length : this.count + 1
    if (this.count <= KEEP) return
    const all = keysWith(this.storage, this.prefix)
    all.slice(0, all.length - KEEP).forEach((k) => {
      if (k !== this.prefix + key) this.storage.removeItem(k)
    })
    this.count = Math.min(all.length, KEEP)
  }

  clear(): void {
    keysWith(this.storage, this.prefix).forEach((k) => this.storage.removeItem(k))
    this.count = null
  }
}
