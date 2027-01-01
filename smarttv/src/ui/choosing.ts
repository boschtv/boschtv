/** The rules of the lists of languages and countries (Choices.kt), for the TV and the phone. */
import { partition, sortedByDescending, sortedWith } from '../kit/collections'
import { Texts } from './Texts'

/** What is not chosen yet: what the provider has, most of it in front, and the others by name. */
export function knownFirst<T>(rest: readonly T[], counts: Map<T, number>, name: (it: T) => string): [T[], T[]] {
  const [a, b] = partition(rest, (it) => (counts.get(it) ?? 0) > 0)
  // By name in the app's language: "Österreich" with the O, not after Z.
  return [sortedByDescending(a, (it) => counts.get(it) as number), sortedWith(b, (x, y) => name(x).localeCompare(name(y), Texts.language))]
}

/** The same list with [k] at place [to]; unchanged when there is no such place. */
export function carried(order: string[], k: string, to: number): string[] {
  if (to < 0 || to >= order.length) return order
  const next = order.filter((it) => it !== k)
  next.splice(to, 0, k)
  return next
}
