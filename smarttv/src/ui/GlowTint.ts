/**
 * ui/GlowTint.kt: the colour of the glow under the selected tile.
 *
 * Palette is Android's; here the colours come from `palette()` of HeroArt (the same quantise-and-split
 * method). A picture can only be read when its server allows it (TMDB does, most providers do not):
 * when the read is refused the colour is what Kotlin uses when it has no bitmap, Ink.AccentSoft.
 */
import { MutableStateFlow } from '../kit/flow'
import { hslToHex, palette, rgbToHsl, type Swatch } from './HeroArt'
import { Ink } from './Theme'
import { sized } from './components/Basics'

/**
 * The colour of the glow: the selected tile's own poster, worked out ahead (for the tiles the ring is about
 * to reach) so it is there the moment the ring lands, instead of following the big picture above the rows
 * after it has loaded. Read while drawing only.
 */
export class GlowTintObject {
  /** `GlowTint.color`; set only from here (Kotlin's `private set`). */
  readonly color = new MutableStateFlow<string>(Ink.AccentSoft)
  /** Off (Settings › Look): no colours are worked out at all. */
  enabled = false
  private current: string | null = null
  /** Kotlin's access-ordered LinkedHashMap of at most 600: a Map keeps insertion order, so a hit is put last again. */
  private readonly known = new Map<string, string>()
  private readonly working = new Set<string>()
  /** Reads the pixels of a picture; replaced in tests. Null when the picture cannot be loaded or read. */
  read: (url: string) => Promise<ArrayLike<number> | null> = readPixels

  /** The tile with [poster] is selected: its colour now if known, else as soon as it is worked out. */
  select(poster: string | null): void {
    this.current = poster
    if (!this.enabled) return
    if (poster == null || poster.trim() === '') {
      this.color.value = Ink.AccentSoft
      return
    }
    const k = this.get(poster)
    if (k != null) {
      this.color.value = k
      return
    }
    this.prepare(poster)
  }

  /** A fixed colour (a service's own colour, or none). Kotlin's `select(fixed: Color)`. */
  selectFixed(fixed: string): void {
    this.current = null
    this.color.value = glowOf(fixed)
  }

  /** Works out the colour of [poster] in the background, once. */
  prepare(poster: string | null): void {
    if (!this.enabled || poster == null || poster.trim() === '' || this.known.has(poster) || this.working.has(poster)) return
    this.working.add(poster)
    // A small copy of the poster, decoded on its own.
    void this.read(sized(poster, 'w92') ?? poster)
      .catch(() => null)
      .then((data) => {
        const c = (data ? colourOf(data) : null) ?? Ink.AccentSoft
        this.working.delete(poster)
        this.put(poster, c)
        if (this.current === poster) this.color.value = c
      })
  }

  private get(url: string): string | undefined {
    const c = this.known.get(url)
    if (c !== undefined) {
      this.known.delete(url)
      this.known.set(url, c)
    }
    return c
  }

  private put(url: string, c: string): void {
    this.known.delete(url)
    this.known.set(url, c)
    if (this.known.size > 600) this.known.delete(this.known.keys().next().value as string)
  }
}

export const GlowTint = new GlowTintObject()

/** `Palette.from(b).maximumColorCount(12)`: vibrant, light vibrant, dark vibrant, else the dominant colour. */
export function colourOf(data: ArrayLike<number>): string {
  const swatches = palette(data, 12)
  const dominant = swatches.reduce<Swatch | null>((m, s) => (!m || s.population > m.population ? s : m), null)
  const s = pick(swatches, VIBRANT) ?? pick(swatches, LIGHT_VIBRANT) ?? pick(swatches, DARK_VIBRANT) ?? dominant
  if (!s) return Ink.AccentSoft
  return glowOf(hslToHex(s.hsl[0], s.hsl[1], s.hsl[2]))
}

/**
 * Components.kt's `glowOf`: the light under the focused tile: the page's own colour made bright, so the
 * glow is warm under a sunset and blue under a night scene.
 */
export function glowOf(tint: string): string {
  const rgb = readColour(tint)
  if (!rgb) return Ink.AccentSoft
  const hsl = rgbToHsl(rgb[0], rgb[1], rgb[2])
  // A grey picture has no colour worth showing: then the app's own soft blue.
  if (hsl[1] < 0.18) return Ink.AccentSoft
  return hslToHex(hsl[0], Math.min(0.95, Math.max(0.6, hsl[1])), 0.6)
}

function readColour(c: string): [number, number, number] | null {
  const hex = /^#([0-9a-fA-F]{6})$/.exec(c)
  if (hex) {
    const n = parseInt(hex[1], 16)
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255]
  }
  const rgba = /^rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/.exec(c)
  return rgba ? [+rgba[1], +rgba[2], +rgba[3]] : null
}

// Palette's default targets, as far as colourOf uses them (same scoring as HeroArt's darkTint).
interface Target { minS: number; s: number; maxS: number; minL: number; l: number; maxL: number }
const VIBRANT: Target = { minS: 0.35, s: 1, maxS: 1, minL: 0.3, l: 0.5, maxL: 0.7 }
const LIGHT_VIBRANT: Target = { minS: 0.35, s: 1, maxS: 1, minL: 0.55, l: 0.74, maxL: 1 }
const DARK_VIBRANT: Target = { minS: 0.35, s: 1, maxS: 1, minL: 0, l: 0.26, maxL: 0.45 }

function pick(swatches: Swatch[], t: Target): Swatch | null {
  let best: Swatch | null = null
  let bestScore = -1
  const maxPop = swatches.reduce((m, s) => Math.max(m, s.population), 1)
  for (const sw of swatches) {
    const [, s, l] = sw.hsl
    if (s < t.minS || s > t.maxS || l < t.minL || l > t.maxL) continue
    const score = 0.24 * (1 - Math.abs(s - t.s)) + 0.52 * (1 - Math.abs(l - t.l)) + 0.24 * (sw.population / maxPop)
    if (score > bestScore) {
      bestScore = score
      best = sw
    }
  }
  return best
}

/** The pixels of a 46 x 69 copy of the picture, or null when it does not load or its server forbids reading it. */
function readPixels(url: string): Promise<ArrayLike<number> | null> {
  return new Promise((resolve) => {
    const img = new window.Image()
    img.crossOrigin = 'anonymous'
    img.onload = () => {
      try {
        const cv = document.createElement('canvas')
        cv.width = 46
        cv.height = 69
        const g = cv.getContext('2d')
        if (!g) return resolve(null)
        g.drawImage(img, 0, 0, 46, 69)
        resolve(g.getImageData(0, 0, 46, 69).data)
      } catch (e) {
        resolve(null) // a server that does not let a page read its pictures: the plain colour
      }
    }
    img.onerror = () => resolve(null)
    img.src = url
  })
}

// `cachedBitmap(ctx, url)` of GlowTint.kt is not ported: the browser keeps decoded pictures itself, and the
// shared components that use it in Kotlin (Components.kt) have their own web counterpart.
