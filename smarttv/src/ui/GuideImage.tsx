/**
 * ui/GuideImage.kt: the guide's pictures at the size they are shown. The Dutch guide's pictures come from
 * Ziggo's image service as upright posters of 1920 x 2880; the same picture is there wide (3840 x 2160,
 * "_h8_"), and the service scales on request ("?w=640"). Other guides' pictures are used as they are.
 */
import { useEffect, useMemo, useState, type CSSProperties } from 'react'
import { distinct, filterNotNull } from '../kit/collections'
import { Image, type ContentScale } from '../kit/Image'
import { Warm } from './components/Cards'

export const GuideImages = {
  ziggo: /^(https?:\/\/[^/]*ziggogo\.tv\/image-service\/[^?]*_[a-z])_v\d+(_[a-z]{2}\.jpg)(\?.*)?$/,
  ziggoAny: /^(https?:\/\/[^/]*ziggogo\.tv\/image-service\/[^?]*)(\?.*)?$/,

  /** The wide version of [url], [width] pixels across; null when there is none to ask for. */
  wide(url: string | null | undefined, width: number): string | null {
    if (url == null) return null
    const m = GuideImages.ziggo.exec(url)
    return m === null ? null : `${m[1]}_h8${m[2]}?w=${width}`
  },

  /** [url] itself, [width] pixels across where the service can scale it. */
  sized(url: string | null | undefined, width: number): string | null {
    if (url == null) return null
    const m = GuideImages.ziggoAny.exec(url)
    return m !== null ? `${m[1]}?w=${width}` : url
  },

  /** Wide versions the image service turned out not to have: not asked for again, each time their tile comes by. */
  missing: new Set<string>(),
  noSuch(url: string): void {
    if (GuideImages.missing.size > 4000) GuideImages.missing.clear()
    GuideImages.missing.add(url)
  },

  /** What to show for [url], best first: its wide version when [wide] (unless known not to be there), then the picture itself. */
  choices(url: string | null | undefined, wide: boolean, width: number): string[] {
    const w = wide ? GuideImages.wide(url, width) : null
    return distinct(filterNotNull([w !== null && !GuideImages.missing.has(w) ? w : null, GuideImages.sized(url, width)]))
  },

  /** The picture a [GuideImage] with the same arguments shows, into memory before its tile is on screen. */
  warm(url: string | null | undefined, wide: boolean, width: number): void {
    const c = GuideImages.choices(url, wide, width)
    const first = c[0]
    if (first === undefined) return
    Warm.picture(first, () => {
      if (c.length > 1) {
        if (GuideImages.notThere()) GuideImages.noSuch(first)
        Warm.picture(c[1])
      }
    })
  },

  /**
   * Kotlin: the server answered 404. A page is not told why a picture failed; a picture that fails while the
   * TV is online is taken as not there. (A picture that timed out is then not asked for again either, until
   * 4000 others are missing: the tile shows the picture itself instead of its wide version.)
   */
  notThere(): boolean {
    return typeof navigator === 'undefined' || navigator.onLine !== false
  },
}

/**
 * A guide picture: [wide] for a wide frame (a tile, the big picture), else the picture as it is (a poster).
 * When the wide version is not there, the picture itself, cropped.
 */
export function GuideImage(p: {
  url: string | null | undefined
  wide: boolean
  width: number
  className?: string
  style?: CSSProperties
  contentDescription?: string | null
  contentScale?: ContentScale
}): JSX.Element | null {
  const choices = useMemo(() => GuideImages.choices(p.url, p.wide, p.width), [p.url, p.wide, p.width])
  const [at, setAt] = useState(0)
  useEffect(() => setAt(0), [choices])
  const model = choices[at]
  if (model === undefined) return null
  return (
    <Image
      src={model}
      alt={p.contentDescription ?? undefined}
      className={p.className}
      style={p.style}
      scale={p.contentScale ?? 'crop'}
      onError={() => {
        if (at < choices.length - 1) {
          if (GuideImages.notThere()) GuideImages.noSuch(model)
          setAt(at + 1)
        }
      }}
    />
  )
}
