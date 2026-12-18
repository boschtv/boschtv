/**
 * Kotlin's `Long` bit masks (genres, services) as plain numbers. JavaScript's `&` and `|` work on 32 bits,
 * so a mask with a bit above 31 would be cut. These split a mask into its upper and lower 32 bits; they are
 * exact for any mask that fits in 53 bits (the app's masks are far below that), and for non-negative ones.
 *
 * The same helpers will exist in src/core (written by someone else); this copy keeps the database free of
 * a dependency on it and can be replaced by an import when that file lands.
 */
const TWO32 = 4294967296

function parts(a: number): [number, number] {
  return [Math.floor(a / TWO32), a >>> 0]
}

function join(hi: number, lo: number): number {
  return (hi >>> 0) * TWO32 + (lo >>> 0)
}

/** `a and b` */
export function bitAnd(a: number, b: number): number {
  const [ah, al] = parts(a)
  const [bh, bl] = parts(b)
  return join(ah & bh, al & bl)
}

/** `a or b` */
export function bitOr(a: number, b: number): number {
  const [ah, al] = parts(a)
  const [bh, bl] = parts(b)
  return join(ah | bh, al | bl)
}

/** `a and b.inv()`: [a] without the bits of [b]. */
export function bitAndNot(a: number, b: number): number {
  const [ah, al] = parts(a)
  const [bh, bl] = parts(b)
  return join(ah & ~bh, al & ~bl)
}

/** `(a and b) != 0` */
export function bitsOverlap(a: number, b: number): boolean {
  if (a < TWO32 && b < TWO32 && a >= 0 && b >= 0) return (a & b) !== 0
  return bitAnd(a, b) !== 0
}
