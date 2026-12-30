/**
 * ui/GuideImage.kt: the guide's pictures at the size they are shown. The Dutch guide's pictures come from
 * Ziggo's image service as upright posters of 1920 x 2880; the same picture is there wide (3840 x 2160,
 * "_h8_", and for one in three only "_h10_"), and the service scales on request ("?w=640"). Other guides' pictures are used as they are.
 */
import { useEffect, useMemo, useState, type CSSProperties } from 'react'
import { distinct, filterNotNull } from '../kit/collections'
import { Image, type ContentScale } from '../kit/Image'
import { Warm } from './components/Cards'

export const GuideImages = {
  ziggo: /^(https?:\/\/[^/]*ziggogo\.tv\/image-service\/[^?]*_[a-z])_v\d+(_[a-z]{2}\.jpg)(\?.*)?$/,
  ziggoAny: /^(https?:\/\/[^/]*ziggogo\.tv\/image-service\/[^?]*)(\?.*)?$/,

  /** The wide versions to ask for of [url], best first, [width] pixels across; none when it has no such versions. */
  wide(url: string | null | undefined, width: number): string[] {
    const m = url == null ? null : GuideImages.ziggo.exec(url)
    return m === null ? [] : ['h8', 'h10'].map((it) => `${m[1]}_${it}${m[2]}?w=${width}`)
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

  /** What to show for [url], best first: its wide versions when [wide] (those not known to be missing), then the picture itself. */
  choices(url: string | null | undefined, wide: boolean, width: number): string[] {
    const wides = wide ? GuideImages.wide(url, width).filter((it) => !GuideImages.missing.has(it)) : []
    return distinct(wides.concat(filterNotNull([GuideImages.sized(url, width)])))
  },

  /** The picture a [GuideImage] with the same arguments shows, into memory before its tile is on screen. */
  warm(url: string | null | undefined, wide: boolean, width: number): void {
    const from = (left: string[]): void => {
      const first = left[0]
      if (first === undefined) return
      Warm.picture(first, () => {
        if (left.length > 1) {
          if (GuideImages.notThere()) GuideImages.noSuch(first)
          from(left.slice(1))
        }
      })
    }
    from(GuideImages.choices(url, wide, width))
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
 * When no wide version is there, the picture itself, cropped.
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
