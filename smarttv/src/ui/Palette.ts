/**
 * Android's Palette, line for line: androidx.palette.graphics (Palette, ColorCutQuantizer, Target) and the
 * HSL half of androidx.core.graphics.ColorUtils.
 *
 * The page behind the big picture takes its colour from a picture (HeroArt's darkTint, GlowTint's
 * colourOf), and Google TV works that colour out with Palette. A shortened version of the method gives
 * another colour for many pictures (it let a brown through where Palette leaves skin-like colours out), so
 * this is the whole method, with nothing left out or rearranged:
 *
 *  - the arithmetic is Java's: 32-bit floats (`Math.fround` after every step) and whole-number division;
 *  - a large picture is first made small the way `Bitmap.createScaledBitmap(.., filter = false)` does;
 *  - the boxes of colour wait in Java's PriorityQueue (a binary heap), in that heap's own order;
 *  - the six targets are filled in Palette's order, and a colour given to one is not given to the next.
 *
 * When Palette changes on Android, change this file with it. `Palette.test.ts` checks it against the
 * colours the Android app shows for three real pictures (`Palette.fixtures.ts`).
 */

const f = Math.fround

export interface Swatch {
  /** Red, green, blue: 0..255. */
  rgb: [number, number, number]
  /** Hue 0..360, saturation 0..1, lightness 0..1 (`Swatch.getHsl()`). */
  hsl: [number, number, number]
  population: number
}

export interface Palette {
  swatches: Swatch[]
  dominantSwatch: Swatch | null
  lightVibrantSwatch: Swatch | null
  vibrantSwatch: Swatch | null
  darkVibrantSwatch: Swatch | null
  lightMutedSwatch: Swatch | null
  mutedSwatch: Swatch | null
  darkMutedSwatch: Swatch | null
}

// ---- ColorUtils ---------------------------------------------------------------------------------

function constrain(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v
}

/** `ColorUtils.RGBToHSL`. */
export function rgbToHsl(r: number, g: number, b: number): [number, number, number] {
  const rf = f(r / 255)
  const gf = f(g / 255)
  const bf = f(b / 255)
  const max = Math.max(rf, gf, bf)
  const min = Math.min(rf, gf, bf)
  const delta = f(max - min)
  let h = 0
  let s = 0
  const l = f(f(max + min) / 2)
  if (max !== min) {
    if (max === rf) h = f(f(f(gf - bf) / delta) % 6)
    else if (max === gf) h = f(f(f(bf - rf) / delta) + 2)
    else h = f(f(f(rf - gf) / delta) + 4)
    s = f(delta / f(1 - Math.abs(f(f(2 * l) - 1))))
  }
  h = f(f(h * 60) % 360)
  if (h < 0) h = f(h + 360)
  return [constrain(h, 0, 360), constrain(s, 0, 1), constrain(l, 0, 1)]
}

/** `ColorUtils.HSLToColor`, as red, green and blue. */
export function hslToRgb(h: number, s: number, l: number): [number, number, number] {
  h = f(h)
  s = f(s)
  l = f(l)
  const c = f(f(1 - Math.abs(f(f(2 * l) - 1))) * s)
  const m = f(l - f(0.5 * c))
  const x = f(c * f(1 - Math.abs(f(f(f(h / 60) % 2) - 1))))
  const hueSegment = Math.floor(Math.floor(h) / 60) // `(int) h / 60`: the cast first, then a whole-number division
  const up = (v: number) => constrain(Math.round(f(255 * v)), 0, 255)
  const cm = f(c + m)
  const xm = f(x + m)
  switch (hueSegment) {
    case 0: return [up(cm), up(xm), up(m)]
    case 1: return [up(xm), up(cm), up(m)]
    case 2: return [up(m), up(cm), up(xm)]
    case 3: return [up(m), up(xm), up(cm)]
    case 4: return [up(xm), up(m), up(cm)]
    case 5:
    case 6: return [up(cm), up(m), up(xm)]
    default: return [0, 0, 0]
  }
}

export function hex(rgb: [number, number, number]): string {
  const two = (n: number) => (n < 16 ? '0' : '') + n.toString(16)
  return '#' + two(rgb[0]) + two(rgb[1]) + two(rgb[2])
}

/** `Color(ColorUtils.HSLToColor(hsl))` as `#rrggbb`. */
export function hslToHex(h: number, s: number, l: number): string {
  return hex(hslToRgb(h, s, l))
}

// ---- Palette.Builder ----------------------------------------------------------------------------

/** `DEFAULT_RESIZE_BITMAP_AREA`. */
const RESIZE_AREA = 112 * 112
/** `DEFAULT_CALCULATE_NUMBER_COLORS`. */
const DEFAULT_COLORS = 16

/**
 * `Palette.from(bitmap).maximumColorCount(maxColors).generate()`. [pixels] are the picture's bytes, four
 * for each pixel (red, green, blue, alpha) as a canvas gives them, row after row, [width] pixels to a row.
 */
export function paletteOf(pixels: ArrayLike<number>, width: number, height: number, maxColors: number = DEFAULT_COLORS): Palette {
  return paletteOfSmall(scaleBitmapDown(pixels, width, height), maxColors)
}

/** The same for pixels that are small enough already: nothing is left out, whatever their number. */
export function paletteOfSmall(pixels: ArrayLike<number>, maxColors: number = DEFAULT_COLORS): Palette {
  return generate(quantize(pixels, maxColors))
}

/** The size Palette makes a picture before it counts colours: at most 112 x 112 pixels in area. */
export function scaledSize(width: number, height: number): [number, number] {
  const area = width * height
  if (area <= RESIZE_AREA) return [width, height]
  const ratio = Math.sqrt(RESIZE_AREA / area)
  return [Math.ceil(width * ratio), Math.ceil(height * ratio)]
}

/**
 * `Bitmap.createScaledBitmap(bitmap, w, h, false)`: no smoothing, one pixel of the large picture for each
 * of the small one. Skia takes the pixel under the middle of the small pixel, and the one before it when
 * that middle lies exactly on a border (a picture made half as wide keeps columns 0, 2, 4...).
 */
export function scaleBitmapDown(pixels: ArrayLike<number>, width: number, height: number): ArrayLike<number> {
  const [w, h] = scaledSize(width, height)
  if (w === width && h === height) return pixels
  const out = new Uint8Array(w * h * 4)
  const stepX = f(1 / f(w / width))
  const stepY = f(1 / f(h / height))
  const BIAS = 1 / 65536
  for (let y = 0; y < h; y++) {
    const sy = constrain(Math.floor((y + 0.5) * stepY - BIAS), 0, height - 1)
    for (let x = 0; x < w; x++) {
      const sx = constrain(Math.floor((x + 0.5) * stepX - BIAS), 0, width - 1)
      const from = (sy * width + sx) * 4
      const to = (y * w + x) * 4
      out[to] = pixels[from]
      out[to + 1] = pixels[from + 1]
      out[to + 2] = pixels[from + 2]
      out[to + 3] = pixels[from + 3]
    }
  }
  return out
}

// ---- ColorCutQuantizer --------------------------------------------------------------------------

const WORD = 5 // QUANTIZE_WORD_WIDTH
const MASK = (1 << WORD) - 1

const qRed = (c: number) => (c >> (WORD + WORD)) & MASK
const qGreen = (c: number) => (c >> WORD) & MASK
const qBlue = (c: number) => c & MASK

function swatchOf(r5: number, g5: number, b5: number, population: number): Swatch {
  // approximateToRgb888: the five bits moved up, nothing filled in below (so never above 248).
  const rgb: [number, number, number] = [(r5 << 3) & 255, (g5 << 3) & 255, (b5 << 3) & 255]
  return { rgb, hsl: rgbToHsl(rgb[0], rgb[1], rgb[2]), population }
}

/** `Palette.DEFAULT_FILTER`: not near white, not near black, not on the "I line" of skin colours. */
function ignored(hsl: [number, number, number]): boolean {
  const white = hsl[2] >= f(0.95)
  const black = hsl[2] <= f(0.05)
  const nearRedILine = hsl[0] >= 10 && hsl[0] <= 37 && hsl[1] <= f(0.82)
  return white || black || nearRedILine
}

function quantize(pixels: ArrayLike<number>, maxColors: number): Swatch[] {
  const hist = new Int32Array(1 << (WORD * 3))
  for (let i = 0; i + 3 < pixels.length; i += 4) {
    hist[((pixels[i] >> 3) << (WORD + WORD)) | ((pixels[i + 1] >> 3) << WORD) | (pixels[i + 2] >> 3)]++
  }
  let distinct = 0
  for (let color = 0; color < hist.length; color++) {
    if (hist[color] > 0 && ignored(swatchOf(qRed(color), qGreen(color), qBlue(color), 0).hsl)) hist[color] = 0
    if (hist[color] > 0) distinct++
  }
  const colors = new Int32Array(distinct)
  let at = 0
  for (let color = 0; color < hist.length; color++) if (hist[color] > 0) colors[at++] = color

  if (distinct <= maxColors) {
    // The picture has fewer colours than asked for: the colours themselves.
    const out: Swatch[] = []
    for (let i = 0; i < colors.length; i++) out.push(swatchOf(qRed(colors[i]), qGreen(colors[i]), qBlue(colors[i]), hist[colors[i]]))
    return out
  }

  /** A box of colours: a stretch of [colors], both ends counted. */
  class Vbox {
    lower: number
    upper: number
    population = 0
    minRed = 0
    maxRed = 0
    minGreen = 0
    maxGreen = 0
    minBlue = 0
    maxBlue = 0

    constructor(lower: number, upper: number) {
      this.lower = lower
      this.upper = upper
      this.fitBox()
    }

    volume(): number {
      return (this.maxRed - this.minRed + 1) * (this.maxGreen - this.minGreen + 1) * (this.maxBlue - this.minBlue + 1)
    }

    canSplit(): boolean {
      return 1 + this.upper - this.lower > 1
    }

    fitBox(): void {
      let minRed = 2147483647
      let minGreen = 2147483647
      let minBlue = 2147483647
      let maxRed = -2147483648
      let maxGreen = -2147483648
      let maxBlue = -2147483648
      let count = 0
      for (let i = this.lower; i <= this.upper; i++) {
        const color = colors[i]
        count += hist[color]
        const r = qRed(color)
        const g = qGreen(color)
        const b = qBlue(color)
        if (r > maxRed) maxRed = r
        if (r < minRed) minRed = r
        if (g > maxGreen) maxGreen = g
        if (g < minGreen) minGreen = g
        if (b > maxBlue) maxBlue = b
        if (b < minBlue) minBlue = b
      }
      this.minRed = minRed
      this.maxRed = maxRed
      this.minGreen = minGreen
      this.maxGreen = maxGreen
      this.minBlue = minBlue
      this.maxBlue = maxBlue
      this.population = count
    }

    /** Splits this box at the middle of its population along its longest side; returns the new half. */
    splitBox(): Vbox {
      const splitPoint = this.findSplitPoint()
      const newBox = new Vbox(splitPoint + 1, this.upper)
      this.upper = splitPoint
      this.fitBox()
      return newBox
    }

    /** 0 red, 1 green, 2 blue: red wins a tie, then green. */
    longestDimension(): number {
      const red = this.maxRed - this.minRed
      const green = this.maxGreen - this.minGreen
      const blue = this.maxBlue - this.minBlue
      if (red >= green && red >= blue) return 0
      if (green >= red && green >= blue) return 1
      return 2
    }

    findSplitPoint(): number {
      const dimension = this.longestDimension()
      // Sorted along the longest side: the colours are repacked with that side first, sorted as plain
      // numbers, and packed back (so the other two sides decide between equals, in Palette's order).
      modifySignificantOctet(colors, dimension, this.lower, this.upper)
      colors.subarray(this.lower, this.upper + 1).sort() // lint-compat: allow whole numbers in a typed array, equals are the same number
      modifySignificantOctet(colors, dimension, this.lower, this.upper)
      const midPoint = Math.floor(this.population / 2)
      for (let i = this.lower, count = 0; i <= this.upper; i++) {
        count += hist[colors[i]]
        // Never split on the upper end: that would give the same box again.
        if (count >= midPoint) return Math.min(this.upper - 1, i)
      }
      return this.lower
    }

    averageColor(): Swatch {
      let redSum = 0
      let greenSum = 0
      let blueSum = 0
      let total = 0
      for (let i = this.lower; i <= this.upper; i++) {
        const color = colors[i]
        const n = hist[color]
        total += n
        redSum += n * qRed(color)
        greenSum += n * qGreen(color)
        blueSum += n * qBlue(color)
      }
      const mean = (sum: number) => Math.round(f(f(sum) / f(total)))
      return swatchOf(mean(redSum), mean(greenSum), mean(blueSum), total)
    }
  }

  // The largest box is split first: java.util.PriorityQueue with `rhs.getVolume() - lhs.getVolume()`.
  const queue = new JavaPriorityQueue<Vbox>((lhs, rhs) => rhs.volume() - lhs.volume())
  queue.offer(new Vbox(0, colors.length - 1))
  while (queue.size() < maxColors) {
    const vbox = queue.poll()
    if (vbox !== null && vbox.canSplit()) {
      queue.offer(vbox.splitBox())
      queue.offer(vbox)
    } else break // nothing left to split
  }
  const out: Swatch[] = []
  for (const vbox of queue.items()) {
    const swatch = vbox.averageColor()
    // The average of a box can still be a colour that is left out.
    if (!ignored(swatch.hsl)) out.push(swatch)
  }
  return out
}

function modifySignificantOctet(a: Int32Array, dimension: number, lower: number, upper: number): void {
  if (dimension === 0) return // already red first
  for (let i = lower; i <= upper; i++) {
    const c = a[i]
    // Green first swaps red and green; blue first swaps red and blue. Doing it twice gives the colour back.
    a[i] = dimension === 1 ? (qGreen(c) << (WORD + WORD)) | (qRed(c) << WORD) | qBlue(c) : (qBlue(c) << (WORD + WORD)) | (qGreen(c) << WORD) | qRed(c)
  }
}

/** java.util.PriorityQueue: a binary heap in an array. The order of equals, and of [items], is the heap's. */
class JavaPriorityQueue<T> {
  private readonly queue: T[] = []
  constructor(private readonly compare: (a: T, b: T) => number) {}

  size(): number {
    return this.queue.length
  }

  /** In the heap's own order, as Java's iterator gives them. */
  items(): T[] {
    return this.queue.slice()
  }

  offer(e: T): void {
    let k = this.queue.length
    this.queue.push(e)
    while (k > 0) {
      const parent = (k - 1) >>> 1
      const p = this.queue[parent]
      if (this.compare(e, p) >= 0) break
      this.queue[k] = p
      k = parent
    }
    this.queue[k] = e
  }

  poll(): T | null {
    if (this.queue.length === 0) return null
    const result = this.queue[0]
    const x = this.queue.pop() as T
    const size = this.queue.length
    if (size !== 0) {
      let k = 0
      const half = size >>> 1
      while (k < half) {
        let child = (k << 1) + 1
        let c = this.queue[child]
        const right = child + 1
        if (right < size && this.compare(c, this.queue[right]) > 0) c = this.queue[(child = right)]
        if (this.compare(x, c) <= 0) break
        this.queue[k] = c
        k = child
      }
      this.queue[k] = x
    }
    return result
  }
}

// ---- Target and Palette.generate ----------------------------------------------------------------

interface Target {
  minS: number
  s: number
  maxS: number
  minL: number
  l: number
  maxL: number
}

const target = (sat: [number, number, number], light: [number, number, number]): Target => ({
  minS: f(sat[0]), s: f(sat[1]), maxS: f(sat[2]), minL: f(light[0]), l: f(light[1]), maxL: f(light[2]),
})

const VIBRANT_SATURATION: [number, number, number] = [0.35, 1, 1]
const MUTED_SATURATION: [number, number, number] = [0, 0.3, 0.4]
const LIGHT: [number, number, number] = [0.55, 0.74, 1]
const NORMAL: [number, number, number] = [0.3, 0.5, 0.7]
const DARK: [number, number, number] = [0, 0.26, 0.45]

// The order Palette.Builder adds them in; it matters, because a colour given to one target is not given to a later one.
const LIGHT_VIBRANT = target(VIBRANT_SATURATION, LIGHT)
const VIBRANT = target(VIBRANT_SATURATION, NORMAL)
const DARK_VIBRANT = target(VIBRANT_SATURATION, DARK)
const LIGHT_MUTED = target(MUTED_SATURATION, LIGHT)
const MUTED = target(MUTED_SATURATION, NORMAL)
const DARK_MUTED = target(MUTED_SATURATION, DARK)

// Target.normalizeWeights over the default weights (saturation 0.24, lightness 0.52, population 0.24).
const WEIGHT_SUM = f(f(f(0.24) + f(0.52)) + f(0.24))
const WEIGHT_SATURATION = f(f(0.24) / WEIGHT_SUM)
const WEIGHT_LIGHTNESS = f(f(0.52) / WEIGHT_SUM)
const WEIGHT_POPULATION = f(f(0.24) / WEIGHT_SUM)

function generate(swatches: Swatch[]): Palette {
  // findDominantSwatch: the first of the largest.
  let dominant: Swatch | null = null
  for (const s of swatches) if (dominant === null || s.population > dominant.population) dominant = s
  const maxPopulation = dominant !== null ? dominant.population : 1
  const used = new Set<number>()
  const key = (s: Swatch) => (s.rgb[0] << 16) | (s.rgb[1] << 8) | s.rgb[2]

  const scored = (t: Target): Swatch | null => {
    let maxScore = 0
    let best: Swatch | null = null
    for (const swatch of swatches) {
      const [, s, l] = swatch.hsl
      if (!(s >= t.minS && s <= t.maxS && l >= t.minL && l <= t.maxL) || used.has(key(swatch))) continue
      const saturationScore = f(WEIGHT_SATURATION * f(1 - Math.abs(f(s - t.s))))
      const luminanceScore = f(WEIGHT_LIGHTNESS * f(1 - Math.abs(f(l - t.l))))
      const populationScore = f(WEIGHT_POPULATION * f(f(swatch.population) / f(maxPopulation)))
      const score = f(f(saturationScore + luminanceScore) + populationScore)
      if (best === null || score > maxScore) {
        best = swatch
        maxScore = score
      }
    }
    if (best !== null) used.add(key(best)) // every default target is exclusive
    return best
  }

  const lightVibrantSwatch = scored(LIGHT_VIBRANT)
  const vibrantSwatch = scored(VIBRANT)
  const darkVibrantSwatch = scored(DARK_VIBRANT)
  const lightMutedSwatch = scored(LIGHT_MUTED)
  const mutedSwatch = scored(MUTED)
  const darkMutedSwatch = scored(DARK_MUTED)
  return { swatches, dominantSwatch: dominant, lightVibrantSwatch, vibrantSwatch, darkVibrantSwatch, lightMutedSwatch, mutedSwatch, darkMutedSwatch }
}
