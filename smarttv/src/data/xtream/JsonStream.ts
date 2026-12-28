/**
 * Reads a huge JSON array of objects without ever holding all of it: text goes in piece by piece (as it
 * arrives from the network) and each complete element comes out as soon as its last character is seen.
 * The Kotlin code does the same with Moshi's JsonReader: a provider's full film list is 50 to 100 MB.
 *
 * It follows `XtreamClient.forEach`: a top-level array gives its elements; a top-level object (some panels
 * key their lists by id) gives its values; anything else gives nothing. Elements that are not objects
 * (numbers, strings, nested arrays) are skipped, as `asObj()` does. Whether the list was whole is for the
 * caller to ask ([cutOff]).
 *
 * Only the characters of the element being read are kept; nothing is parsed twice.
 */

enum Mode {
  Top,
  SeqNext,
  ObjKey,
  KeyString,
  ObjColon,
  ObjValue,
  Item,
  Done,
}

export class JsonItemReader {
  private mode: Mode = Mode.Top
  private topIsArray = false
  private escape = false
  /** Inside a string of the element (or of a key). */
  private inString = false
  private depth = 0
  /** The element being read is an object (collected), not something skipped. */
  private collect = false
  private parts: string[] = []

  /** Finished elements are passed on as plain objects. */
  constructor() {}

  /** True once the closing bracket of the top-level value was seen. */
  get done(): boolean {
    return this.mode === Mode.Done
  }

  /** No more text comes, and the list was not finished. An answer with nothing in it is not one that was cut off. */
  get cutOff(): boolean {
    return this.mode !== Mode.Done && this.mode !== Mode.Top
  }

  /** Feeds the next piece of text. Returns the objects that were completed by it, in order. */
  push(chunk: string): Array<Record<string, unknown>> {
    const out: Array<Record<string, unknown>> = []
    let start = 0 // where the current element starts in this chunk
    const n = chunk.length
    for (let i = 0; i < n; i++) {
      const c = chunk.charCodeAt(i)
      switch (this.mode) {
        case Mode.Done:
          return out
        case Mode.Top:
          if (c === 0x5b) {
            this.topIsArray = true
            this.mode = Mode.SeqNext
          } else if (c === 0x7b) {
            this.topIsArray = false
            this.mode = Mode.ObjKey
          } else if (!isSpace(c)) {
            this.mode = Mode.Done // a bare value or garbage: nothing to give
          }
          break
        case Mode.SeqNext:
          if (c === 0x5d) this.mode = Mode.Done
          else if (c !== 0x2c && !isSpace(c)) {
            this.beginItem(c)
            start = i
          }
          break
        case Mode.ObjKey:
          if (c === 0x7d) this.mode = Mode.Done
          else if (c === 0x22) {
            this.mode = Mode.KeyString
            this.escape = false
          }
          break
        case Mode.KeyString:
          if (this.escape) this.escape = false
          else if (c === 0x5c) this.escape = true
          else if (c === 0x22) this.mode = Mode.ObjColon
          break
        case Mode.ObjColon:
          if (c === 0x3a) this.mode = Mode.ObjValue
          break
        case Mode.ObjValue:
          if (!isSpace(c)) {
            this.beginItem(c)
            start = i
          }
          break
        case Mode.Item: {
          if (this.inString) {
            if (this.escape) this.escape = false
            else if (c === 0x5c) this.escape = true
            else if (c === 0x22) {
              this.inString = false
              if (this.depth === 0) this.finish(chunk, start, i + 1, out)
            }
            break
          }
          if (c === 0x22) this.inString = true
          else if (c === 0x7b || c === 0x5b) this.depth++
          else if (c === 0x7d || c === 0x5d) {
            if (this.depth === 0) {
              // A bare value ended by the bracket of the list: end it, then let the bracket be seen again.
              this.finish(chunk, start, i, out)
              i--
            } else if (--this.depth === 0) this.finish(chunk, start, i + 1, out)
          } else if (c === 0x2c && this.depth === 0) {
            this.finish(chunk, start, i, out)
          }
          break
        }
      }
    }
    // The element goes on in the next piece.
    if (this.mode === Mode.Item && this.collect) this.parts.push(chunk.slice(start))
    return out
  }

  private beginItem(c: number): void {
    this.mode = Mode.Item
    this.depth = 0
    this.escape = false
    this.inString = false
    this.collect = false
    this.parts = []
    if (c === 0x7b) {
      this.collect = true
      this.depth = 1
    } else if (c === 0x5b) {
      this.depth = 1
    } else if (c === 0x22) {
      this.inString = true
    }
    // Anything else is a bare number, true, false or null: it ends at the next , ] or }.
  }

  private finish(chunk: string, start: number, end: number, out: Array<Record<string, unknown>>): void {
    if (this.collect) {
      this.parts.push(chunk.slice(start, end))
      const text = this.parts.length === 1 ? this.parts[0] : this.parts.join('')
      const value = JSON.parse(text) as Record<string, unknown>
      out.push(value)
    }
    this.parts = []
    this.collect = false
    this.mode = this.topIsArray ? Mode.SeqNext : Mode.ObjKey
  }
}

function isSpace(c: number): boolean {
  return c === 0x20 || c === 0x0a || c === 0x0d || c === 0x09 || c === 0xfeff
}
