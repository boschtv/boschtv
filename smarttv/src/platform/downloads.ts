import { MutableStateFlow, type StateFlow } from '../kit/flow'

/** What a download is, as its page shows it without internet: all of it is kept with the file. */
export interface DownloadInfo {
  /** The provider it is from (App.ts): another one has other titles. */
  readonly subscription: number
  readonly titleKey: string
  readonly name: string
  /** A film's year; an episode's name. */
  readonly line: string
  readonly genres: number
  /** The file: a film's stream, or the episode it belongs to. */
  readonly streamId: number | null
  readonly container: string | null
  readonly episodeId: string | null
  readonly season: number
  readonly number: number
  readonly durationSecs: number
  /** Pictures, in the text itself (data:). */
  readonly poster: string | null
  readonly still: string | null
  /** The other files of the same film or episode, by key: this one plays for them. */
  readonly same: readonly string[]
  /** Which of its files this is, in words ("1080p"). */
  readonly quality?: string
  /** The file has no subtitles for the viewer: which to get with it. */
  readonly subs?: DownloadSubs
}

export interface DownloadSubs {
  /** What they are kept under, where the player looks (OnlineSubtitles). */
  readonly contentKey: string
  readonly language: string
  readonly year: number | null
  /** What they have to fit: the file's frames a second (null: it does not say), and whether it is in 4K. */
  readonly fps: number | null
  readonly uhd: boolean
}

export interface Download {
  readonly key: string
  readonly info: DownloadInfo
  readonly state: 'waiting' | 'loading' | 'done' | 'failed'
  readonly bytes: number
  /** 0: the provider did not say. */
  readonly total: number
  /** Bytes a second, while it comes in; 0: not known yet. */
  readonly speed: number
}

export interface DownloadList {
  readonly items: readonly Download[]
  /** Room on the phone, in bytes. */
  readonly free: number
  readonly mobileData: boolean
  /** Something streams: the downloads wait, as a provider may allow one connection. */
  readonly held: boolean
}

/** The app shell's side (platforms/phone/player: Downloads.swift). */
export interface DownloadShell {
  list(): Promise<unknown>
  listen(changed: (list: unknown) => void): void
  ask(what: string, more: Record<string, unknown>): void
}

const NONE: DownloadList = { items: [], free: 0, mobileData: false, held: false }

/** The films and episodes kept on the phone. The shell keeps the list and does the fetching; this is its mirror. */
export class Downloads {
  private readonly _list = new MutableStateFlow<DownloadList>(NONE)
  readonly list: StateFlow<DownloadList> = this._list
  private shell: DownloadShell | null = null
  private subscription = 0

  /** Whether this device can keep anything: only the phone app in its shell. */
  get available(): boolean {
    return this.shell !== null
  }

  async start(shell: DownloadShell): Promise<void> {
    try {
      const first = await shell.list()
      this.shell = shell
      this.read(first)
      shell.listen((list) => this.read(list))
    } catch (_e) {
      // An older shell without downloads.
    }
  }

  /** The provider in use, and those there are: what was kept from one that is gone goes too. */
  use(subscription: number, all: readonly number[]): void {
    this.subscription = subscription
    if (all.length === 0) return
    for (const d of this._list.value.items) if (all.indexOf(d.info.subscription) < 0) this.remove(d.key)
  }

  /** The name a file of the provider in use is kept under, from its address; null for anything but a film or episode. */
  keyOf(address: string): string | null {
    const m = /\/(movie|series)\/[^/]+\/[^/]+\/([A-Za-z0-9_-]+)\.([A-Za-z0-9]+)$/.exec(address)
    return m === null ? null : m[1] + '-' + this.subscription + '-' + m[2] + '.' + m[3]!.toLowerCase()
  }

  /** What was asked for last that a kept file stood in for, and that file. */
  private stood: { asked: string; key: string } | null = null
  private readonly pace = new Map<string, { at: number; bytes: number; speed: number }>()

  /**
   * The kept file to play for [address]: itself, or another file of the same film or episode, as what is on the
   * phone is there at once. With internet not when another of its files is asked for right after: then the viewer
   * chose that version in the player.
   */
  fileFor(address: string, online: boolean): string | null {
    const key = this.keyOf(address)
    if (key === null) return null
    const done = this._list.value.items.filter((d) => d.state === 'done')
    if (done.some((d) => d.key === key)) return key
    const other = done.find((d) => d.info.same.indexOf(key) >= 0)?.key ?? null
    if (other === null || !online) return other
    const had = this.stood
    if (had !== null && had.key === other && had.asked !== key) return null
    this.stood = { asked: key, key: other }
    return other
  }

  /** Nothing plays any more: the next film or episode starts from the phone again. */
  closed(): void {
    this.stood = null
  }

  add(address: string, userAgent: string, info: DownloadInfo): void {
    const key = this.keyOf(address)
    if (key !== null) this.shell?.ask('add', { key, url: address, userAgent, info: JSON.stringify(info) })
  }

  /** One that failed, once more. */
  again(d: Download): void {
    this.shell?.ask('add', { key: d.key, info: JSON.stringify(d.info) })
  }

  remove(key: string): void {
    this.shell?.ask('remove', { key })
  }

  mobileData(on: boolean): void {
    this.shell?.ask('mobileData', { on })
  }

  /** Measured over two seconds or more, and evened out: it says how fast it goes, not every hiccup. */
  private speedOf(key: string, bytes: number): number {
    const now = Date.now()
    const had = this.pace.get(key)
    if (had === undefined || bytes < had.bytes || now - had.at > 15_000) {
      this.pace.set(key, { at: now, bytes, speed: 0 })
      return 0
    }
    const ms = now - had.at
    if (ms < 2000) return had.speed
    const speed = ((bytes - had.bytes) * 1000) / ms
    const even = had.speed === 0 ? speed : 0.6 * had.speed + 0.4 * speed
    this.pace.set(key, { at: now, bytes, speed: even })
    return even
  }

  private read(list: unknown): void {
    const l = list as { items?: ReadonlyArray<{ key: string; info: string; state: Download['state']; bytes: number; total: number }>; free?: number; mobileData?: boolean; held?: boolean }
    const known = new Map(this._list.value.items.map((d) => [d.key, d.info]))
    const items: Download[] = []
    for (const x of l.items ?? []) {
      // The pictures are in it: read once, not at every tick.
      let info = known.get(x.key)
      try {
        info = info ?? (JSON.parse(x.info) as DownloadInfo)
      } catch (_e) {
        continue
      }
      items.push({ key: x.key, info, state: x.state, bytes: x.bytes, total: x.total, speed: x.state === 'loading' ? this.speedOf(x.key, x.bytes) : 0 })
    }
    this._list.value = { items, free: l.free ?? 0, mobileData: l.mobileData === true, held: l.held === true }
  }
}

export const downloads = /* @__PURE__ */ new Downloads()
