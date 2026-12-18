/**
 * Kotlin's `==` for the values the app keeps in state.
 *
 * A `MutableStateFlow`, Compose's `mutableStateOf` and the keys of `LaunchedEffect` all ask `equals`: a
 * new list, set, map or data class with the same content is no change, and nobody is told. JavaScript's
 * `===` would call every new list a change, and a screen would build its rows a second time where
 * Android builds them once. So the flows in `flow.ts` compare with this.
 *
 *   list, set, map             by content, like Kotlin's collections
 *   a plain object `{ … }`     by content, like a data class (an interface in the port)
 *   an instance of a class     by its own `equals(other)` when it has one, else only itself:
 *                              Kotlin classes without `data` compare that way too
 *   an empty `{}`              only itself: it is used as a mark, like Kotlin's `Any()`
 */
export function sameValue(a: unknown, b: unknown): boolean {
  return same(a, b, 0)
}

/** Deeper than this is no data any more (or goes round in a circle): then only the same object is the same. */
const DEEPEST = 24

interface WithEquals {
  equals(other: unknown): boolean
}

function plain(o: object): boolean {
  const proto = Object.getPrototypeOf(o)
  return proto === Object.prototype || proto === null
}

function same(a: unknown, b: unknown, depth: number): boolean {
  if (Object.is(a, b)) return true
  if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null) return false
  if (depth > DEEPEST) return false

  if (Array.isArray(a)) {
    if (!Array.isArray(b) || a.length !== b.length) return false
    for (let i = 0; i < a.length; i++) if (!same(a[i], b[i], depth + 1)) return false
    return true
  }
  if (Array.isArray(b)) return false

  if (a instanceof Set) {
    if (!(b instanceof Set) || a.size !== b.size) return false
    let all = true
    a.forEach((it) => {
      if (all && !b.has(it)) all = false
    })
    return all
  }
  if (a instanceof Map) {
    if (!(b instanceof Map) || a.size !== b.size) return false
    let all = true
    a.forEach((value, key) => {
      if (all && !(b.has(key) && same(value, b.get(key), depth + 1))) all = false
    })
    return all
  }
  if (b instanceof Set || b instanceof Map) return false

  if (plain(a)) {
    if (!plain(b)) return false
    const keys = Object.keys(a)
    if (keys.length === 0 || keys.length !== Object.keys(b).length) return false
    const x = a as Record<string, unknown>
    const y = b as Record<string, unknown>
    for (let i = 0; i < keys.length; i++) {
      const k = keys[i]
      if (!Object.prototype.hasOwnProperty.call(y, k) || !same(x[k], y[k], depth + 1)) return false
    }
    return true
  }

  const withEquals = a as Partial<WithEquals>
  if (typeof withEquals.equals === 'function' && Object.getPrototypeOf(a) === Object.getPrototypeOf(b)) {
    return withEquals.equals(b) === true
  }
  return false
}
