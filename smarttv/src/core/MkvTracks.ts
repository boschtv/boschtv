/** One of the tracks a Matroska file (.mkv, .webm) names at its start. */
export interface MkvTrack {
  readonly type: 'video' | 'audio' | 'text'
  /** As the file writes it ("dut", "nl", "pt-BR"); null: it does not say. */
  readonly language: string | null
  readonly name: string | null
  readonly forced: boolean
  /** A picture's frames a second, when the file says. */
  readonly fps?: number
}

const SEGMENT = 0x18538067
const TRACKS = 0x1654ae6b
const ENTRY = 0xae
const EBML = 0x1a45dfa3

/**
 * The tracks in the first piece of a file ([bytes]), or null when it is no Matroska or they are not in this piece.
 * Files are written with them in front, before the film itself.
 */
export function mkvTracks(bytes: Uint8Array): MkvTrack[] | null {
  /** The number at [at] as Matroska writes them, with how many bytes it took; [mark]: with its length marker (ids). */
  const number = (at: number, mark: boolean): [number, number] | null => {
    const first = bytes[at]
    if (first === undefined || first === 0) return null
    let n = 1
    while ((first & (0x80 >> (n - 1))) === 0) n++
    if (at + n > bytes.length) return null
    let value = mark ? first : first & (0xff >> n)
    let open = value === 0xff >> n
    for (let i = 1; i < n; i++) {
      value = value * 256 + bytes[at + i]!
      open = open && bytes[at + i] === 0xff
    }
    // All ones: the size is not known (a stream), so it goes on to the end.
    return [!mark && open ? Infinity : value, n]
  }
  /** What lies in [from, to): each with its id and where it is; stops when [see] returns true. */
  const each = (from: number, to: number, see: (id: number, start: number, end: number) => boolean): boolean => {
    let at = from
    while (at < Math.min(to, bytes.length)) {
      const id = number(at, true)
      const size = id === null ? null : number(at + id[1], false)
      if (id === null || size === null) return false
      const start = at + id[1] + size[1]
      if (see(id[0], start, start + size[0])) return true
      at = start + size[0]
    }
    return false
  }
  const text = (start: number, end: number): string => {
    let s = ''
    for (let i = start; i < end && bytes[i] !== 0; i++) s += '%' + (bytes[i]! < 16 ? '0' : '') + bytes[i]!.toString(16)
    try {
      return decodeURIComponent(s)
    } catch (_e) {
      return ''
    }
  }

  if (number(0, true)?.[0] !== EBML) return null
  let out: MkvTrack[] | null = null
  each(0, bytes.length, (id, start, end) => id === SEGMENT && (each(start, end, (id, start, end) => {
    if (id !== TRACKS) return false
    // Cut off halfway: not all of them.
    if (end > bytes.length) return true
    const list: MkvTrack[] = []
    each(start, end, (id, start, end) => {
      if (id !== ENTRY) return false
      let type = 0
      let language: string | null = null
      let better: string | null = null
      let name: string | null = null
      let forced = false
      let frame = 0
      each(start, end, (id, start, end) => {
        if (id === 0x83) type = bytes[start]!
        else if (id === 0x22b59c) language = text(start, end)
        else if (id === 0x22b59d) better = text(start, end)
        else if (id === 0x536e) name = text(start, end)
        else if (id === 0x55aa) forced = bytes[end - 1] === 1
        // How long a frame lasts, in billionths of a second.
        else if (id === 0x23e383) for (let i = start; i < end; i++) frame = frame * 256 + bytes[i]!
        return false
      })
      // Without a language the format means English, but files that leave it out seldom do.
      if (type === 1 || type === 2 || type === 17) list.push({ type: type === 1 ? 'video' : type === 2 ? 'audio' : 'text', language: better || language || null, name: name || null, forced, ...(type === 1 && frame > 0 ? { fps: 1e9 / frame } : null) })
      return false
    })
    out = list
    return true
  }), true))
  return out
}
