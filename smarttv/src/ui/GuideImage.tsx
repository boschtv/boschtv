/**
 * ui/GuideImage.kt: the guide's pictures at the size they are shown. The Dutch guide's pictures come from
 * Ziggo's image service as upright posters of 1920 x 2880; the same picture is there wide (3840 x 2160,
 * "_h8_"), and the service scales on request ("?w=640"). Other guides' pictures are used as they are.
 */
import { useEffect, useMemo, useState, type CSSProperties } from 'react'
import { distinct, filterNotNull } from '../kit/collections'
import { Image, type ContentScale } from '../kit/Image'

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
  const choices = useMemo(
    () => distinct(filterNotNull([p.wide ? GuideImages.wide(p.url, p.width) : null, GuideImages.sized(p.url, p.width)])),
    [p.url, p.wide, p.width],
  )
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
      onError={() => setAt((i) => (i < choices.length - 1 ? i + 1 : i))}
    />
  )
}
