/**
 * Kotlin's collection helpers under their own names, so ported code reads like the original:
 *
 *     films.sortedByDescending { it.added }.distinctBy { it.title }.take(20)      // Kotlin
 *     take(distinctBy(sortedByDescending(films, (it) => it.added), (it) => it.title), 20)
 *
 * Sorting here is stable on every TV. `Array.prototype.sort` is not stable before Chromium 70, and
 * Kotlin's sorts are, so ported code must sort with these and never with `.sort()` directly.
 * Maps keep the order things were put in, like Kotlin's (LinkedHashMap).
 */

export type Comparator<T> = (a: T, b: T) => number

/** Kotlin's compareValues: null is less than anything; strings compare by code unit, as in Kotlin. */
export function compareValues(a: unknown, b: unknown): number {
  if (a === b) return 0
  if (a === null || a === undefined) return b === null || b === undefined ? 0 : -1
  if (b === null || b === undefined) return 1
  return (a as number) < (b as number) ? -1 : (a as number) > (b as number) ? 1 : 0
}

/** `compareBy({ it.a }, { it.b })`. */
export function compareBy<T>(...selectors: Array<(item: T) => unknown>): Comparator<T> {
  return (a, b) => {
    for (const select of selectors) {
      const c = compareValues(select(a), select(b))
      if (c !== 0) return c
    }
    return 0
  }
}

export function compareByDescending<T>(selector: (item: T) => unknown): Comparator<T> {
  return (a, b) => compareValues(selector(b), selector(a))
}

/** `first.thenBy { it.x }`. */
export function thenBy<T>(first: Comparator<T>, selector: (item: T) => unknown): Comparator<T> {
  return (a, b) => first(a, b) || compareValues(selector(a), selector(b))
}

export function thenByDescending<T>(first: Comparator<T>, selector: (item: T) => unknown): Comparator<T> {
  return (a, b) => first(a, b) || compareValues(selector(b), selector(a))
}

/** `first.then(second)` / `thenComparator`. */
export function thenWith<T>(first: Comparator<T>, second: Comparator<T>): Comparator<T> {
  return (a, b) => first(a, b) || second(a, b)
}

export function reversedOrder<T>(comparator: Comparator<T>): Comparator<T> {
  return (a, b) => comparator(b, a)
}

/** A new, stably sorted list. */
export function sortedWith<T>(list: readonly T[], comparator: Comparator<T>): T[] {
  const tagged = list.map((value, index) => ({ value, index }))
  tagged.sort((a, b) => comparator(a.value, b.value) || a.index - b.index)
  return tagged.map((t) => t.value)
}

export function sortedBy<T>(list: readonly T[], selector: (item: T) => unknown): T[] {
  return sortedWith(list, (a, b) => compareValues(selector(a), selector(b)))
}

export function sortedByDescending<T>(list: readonly T[], selector: (item: T) => unknown): T[] {
  return sortedWith(list, (a, b) => compareValues(selector(b), selector(a)))
}

export function sorted<T>(list: readonly T[]): T[] {
  return sortedWith(list, compareValues)
}

export function sortedDescending<T>(list: readonly T[]): T[] {
  return sortedWith(list, (a, b) => compareValues(b, a))
}

export function groupBy<T, K>(list: readonly T[], key: (item: T) => K): Map<K, T[]> {
  const out = new Map<K, T[]>()
  for (const item of list) {
    const k = key(item)
    const group = out.get(k)
    if (group) group.push(item)
    else out.set(k, [item])
  }
  return out
}

/** The last item with a key wins, as in Kotlin. */
export function associateBy<T, K>(list: readonly T[], key: (item: T) => K): Map<K, T> {
  const out = new Map<K, T>()
  for (const item of list) out.set(key(item), item)
  return out
}

export function associate<T, K, V>(list: readonly T[], pair: (item: T) => [K, V]): Map<K, V> {
  const out = new Map<K, V>()
  for (const item of list) {
    const [k, v] = pair(item)
    out.set(k, v)
  }
  return out
}

export function associateWith<T, V>(list: readonly T[], value: (item: T) => V): Map<T, V> {
  const out = new Map<T, V>()
  for (const item of list) out.set(item, value(item))
  return out
}

/** The first item with a key stays, as in Kotlin. */
export function distinctBy<T, K>(list: readonly T[], key: (item: T) => K): T[] {
  const seen = new Set<K>()
  const out: T[] = []
  for (const item of list) {
    const k = key(item)
    if (!seen.has(k)) {
      seen.add(k)
      out.push(item)
    }
  }
  return out
}

export function distinct<T>(list: readonly T[]): T[] {
  return distinctBy(list, (it) => it)
}

/** `[matching, rest]`. */
export function partition<T>(list: readonly T[], predicate: (item: T) => boolean): [T[], T[]] {
  const yes: T[] = []
  const no: T[] = []
  for (const item of list) (predicate(item) ? yes : no).push(item)
  return [yes, no]
}

export function chunked<T>(list: readonly T[], size: number): T[][] {
  const out: T[][] = []
  for (let i = 0; i < list.length; i += size) out.push(list.slice(i, i + size))
  return out
}

export function zip<A, B>(a: readonly A[], b: readonly B[]): Array<[A, B]> {
  const out: Array<[A, B]> = []
  const n = Math.min(a.length, b.length)
  for (let i = 0; i < n; i++) out.push([a[i] as A, b[i] as B])
  return out
}

export function take<T>(list: readonly T[], n: number): T[] {
  return list.slice(0, Math.max(0, n))
}

export function takeLast<T>(list: readonly T[], n: number): T[] {
  return n <= 0 ? [] : list.slice(Math.max(0, list.length - n))
}

export function drop<T>(list: readonly T[], n: number): T[] {
  return list.slice(Math.max(0, n))
}

export function takeWhile<T>(list: readonly T[], predicate: (item: T) => boolean): T[] {
  const out: T[] = []
  for (const item of list) {
    if (!predicate(item)) break
    out.push(item)
  }
  return out
}

export function dropWhile<T>(list: readonly T[], predicate: (item: T) => boolean): T[] {
  let i = 0
  while (i < list.length && predicate(list[i] as T)) i++
  return list.slice(i)
}

export function mapNotNull<T, R>(list: readonly T[], transform: (item: T, index: number) => R | null | undefined): R[] {
  const out: R[] = []
  for (let i = 0; i < list.length; i++) {
    const r = transform(list[i] as T, i)
    if (r !== null && r !== undefined) out.push(r)
  }
  return out
}

export function filterNotNull<T>(list: ReadonlyArray<T | null | undefined>): T[] {
  return list.filter((it): it is T => it !== null && it !== undefined)
}

export function firstOrNull<T>(list: readonly T[], predicate?: (item: T) => boolean): T | null {
  if (!predicate) return list.length > 0 ? (list[0] as T) : null
  for (const item of list) if (predicate(item)) return item
  return null
}

export function lastOrNull<T>(list: readonly T[], predicate?: (item: T) => boolean): T | null {
  for (let i = list.length - 1; i >= 0; i--) {
    const item = list[i] as T
    if (!predicate || predicate(item)) return item
  }
  return null
}

export function count<T>(list: readonly T[], predicate: (item: T) => boolean): number {
  let n = 0
  for (const item of list) if (predicate(item)) n++
  return n
}

export function sumOf<T>(list: readonly T[], selector: (item: T) => number): number {
  let sum = 0
  for (const item of list) sum += selector(item)
  return sum
}

/** The first of the largest, as in Kotlin. */
export function maxByOrNull<T>(list: readonly T[], selector: (item: T) => unknown): T | null {
  let best: T | null = null
  let bestKey: unknown
  let any = false
  for (const item of list) {
    const k = selector(item)
    if (!any || compareValues(k, bestKey) > 0) {
      best = item
      bestKey = k
      any = true
    }
  }
  return best
}

/** The first of the smallest, as in Kotlin. */
export function minByOrNull<T>(list: readonly T[], selector: (item: T) => unknown): T | null {
  let best: T | null = null
  let bestKey: unknown
  let any = false
  for (const item of list) {
    const k = selector(item)
    if (!any || compareValues(k, bestKey) < 0) {
      best = item
      bestKey = k
      any = true
    }
  }
  return best
}

export function maxOfOrNull<T>(list: readonly T[], selector: (item: T) => number): number | null {
  let best: number | null = null
  for (const item of list) {
    const v = selector(item)
    if (best === null || v > best) best = v
  }
  return best
}

export function minOfOrNull<T>(list: readonly T[], selector: (item: T) => number): number | null {
  let best: number | null = null
  for (const item of list) {
    const v = selector(item)
    if (best === null || v < best) best = v
  }
  return best
}

/** `map.getOrPut(key) { … }`. */
export function getOrPut<K, V>(map: Map<K, V>, key: K, make: () => V): V {
  if (map.has(key)) return map.get(key) as V
  const value = make()
  map.set(key, value)
  return value
}

export function coerceIn(value: number, min: number, max: number): number {
  return value < min ? min : value > max ? max : value
}

export function coerceAtLeast(value: number, min: number): number {
  return value < min ? min : value
}

export function coerceAtMost(value: number, max: number): number {
  return value > max ? max : value
}

/** A shuffled copy. [random] returns 0 ≤ x < 1 (pass a seeded one where Kotlin passes `Random(seed)`). */
export function shuffled<T>(list: readonly T[], random: () => number = Math.random): T[] {
  const out = list.slice()
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1))
    const t = out[i] as T
    out[i] = out[j] as T
    out[j] = t
  }
  return out
}
