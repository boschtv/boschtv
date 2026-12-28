import { JsonObj, asObj } from './Json'
import { formatFixed } from './Kt'

/**
 * What a file is, as far as the provider says (the "info" of get_vod_info and of each episode in
 * get_series_info, which most panels fill from ffprobe): its size on screen, codec, HDR and weight.
 * Every part may be missing; [FileInfo.of] returns null when nothing useful is there.
 */
export class FileInfo {
  constructor(
    readonly width: number,
    readonly height: number,
    readonly codec: string | null,
    readonly hdr: string | null,
    readonly kbps: number,
  ) {}

  /** "4K", "1080p", "720p", "SD"; by width first, so a wide film of 1920×800 still counts as 1080p. */
  get resolution(): string | null {
    if (this.width >= 3200 || this.height >= 2000) return '4K'
    if (this.width >= 1800 || this.height >= 1000) return '1080p'
    if (this.width >= 1200 || this.height >= 700) return '720p'
    if (this.width > 0 || this.height > 0) return 'SD'
    return null
  }

  /** "4.5 Mbps", or null when unknown. */
  get rate(): string | null {
    return this.kbps >= 100 && this.kbps <= 200000 ? formatFixed(this.kbps / 1000.0, 1) + ' Mbps' : null
  }

  /** "1080p · HEVC · HDR · 4.5 Mbps", leaving out what is unknown. */
  describe(): string {
    const parts: string[] = []
    if (this.resolution !== null) parts.push(this.resolution)
    if (this.codec !== null) parts.push(this.codec)
    if (this.hdr !== null) parts.push(this.hdr)
    if (this.rate !== null) parts.push(this.rate)
    return parts.join(' · ')
  }

  // Android also has FileInfo.of(Format, kbps), which reads what the player itself sees in the playing file.
  // That one belongs to the player of each platform (src/player), not to the rules here.

  /** Picture formats: a file's cover art, which some panels report as its video. */
  private static readonly PICTURES = ['png', 'mjpeg', 'jpeg', 'jpg', 'bmp', 'gif', 'webp', 'tiff']

  static of(info: JsonObj | null): FileInfo | null {
    // A file can carry its poster as an extra "video" stream; when that is what the provider read, its
    // size and codec say nothing about the film (a 4K "PNG"). Only the weight is kept then.
    let v = info?.obj('video') ?? null
    if (v !== null) {
      const name = v.str('codec_name')
      if ((name !== null && FileInfo.PICTURES.indexOf(name.toLowerCase()) >= 0) || v.obj('disposition')?.int('attached_pic') === 1) v = null
    }
    const codecName = v?.str('codec_name')?.toLowerCase() ?? null
    const tag = v?.str('codec_tag_string')?.toLowerCase() ?? ''
    let dovi = tag.indexOf('dvh') === 0 || tag.indexOf('dva') === 0 || codecName === 'dvhe'
    if (!dovi && v !== null) {
      dovi = v.list('side_data_list').some((it) => (asObj(it)?.str('side_data_type') ?? '').toLowerCase().indexOf('dovi') >= 0)
    }
    const transfer = v?.str('color_transfer')?.toLowerCase() ?? null
    const hdr = dovi ? 'Dolby Vision' : transfer === 'smpte2084' ? 'HDR10' : transfer === 'arib-std-b67' ? 'HLG' : null
    let codec: string | null
    switch (codecName) {
      case null: codec = null; break
      case 'hevc': case 'h265': codec = 'HEVC'; break
      case 'h264': case 'avc': case 'avc1': codec = 'H.264'; break
      case 'av1': codec = 'AV1'; break
      case 'mpeg2video': codec = 'MPEG-2'; break
      case 'vp9': codec = 'VP9'; break
      default: codec = codecName.toUpperCase()
    }
    const kbps = info?.int('bitrate') ?? 0
    const f = new FileInfo(v?.int('width') ?? 0, v?.int('height') ?? 0, codec, hdr, kbps)
    return f.describe().length > 0 ? f : null
  }
}
