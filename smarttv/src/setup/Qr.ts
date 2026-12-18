/**
 * The QR code of the phone setup: text in, a grid of dark and light out. ui/Login.kt's `qrBitmap` asks
 * ZXing (`QRCodeWriter().encode(text, BarcodeFormat.QR_CODE, 0, 0)`); here the `qrcode` package
 * does the encoding, behind this one function so it can be swapped.
 *
 * What ZXing does with those arguments, and so what this does too:
 *  - error correction L (ZXing's default when no hint is given), the smallest version that holds the text;
 *  - the whole text as one segment, in the mode ZXing's `Encoder.chooseMode` picks: numeric when it is
 *    all digits, alphanumeric when it is all of `0-9 A-Z space $ % * + - . / :`, bytes otherwise (the
 *    package would split a text into several segments, which gives another picture);
 *  - a quiet zone of 4 light modules on every side (ZXing's default margin; width and height 0 mean
 *    "as small as it gets", one pixel per module).
 * Checked against Android: the code for "http://10.0.2.15:8765" is the same, module for module, as the
 * one in the Android app's picture.
 */
import { create, type QrSegment } from 'qrcode/lib/core/qrcode.js'

/** ZXing's QUIET_ZONE_SIZE. */
export const QUIET_ZONE = 4

function chooseMode(text: string): QrSegment['mode'] {
  if (/^[0-9]+$/.test(text)) return 'numeric'
  if (/^[0-9A-Z $%*+\-./:]+$/.test(text)) return 'alphanumeric'
  return 'byte'
}

/** The QR code of [text]: rows of modules, true for dark, with the quiet zone around it. */
export function qrGrid(text: string): boolean[][] {
  const code = create([{ data: text, mode: chooseMode(text) }], { errorCorrectionLevel: 'L' })
  const n = code.modules.size
  const total = n + 2 * QUIET_ZONE
  const rows: boolean[][] = []
  for (let y = 0; y < total; y++) {
    const row: boolean[] = []
    for (let x = 0; x < total; x++) {
      const inside = x >= QUIET_ZONE && y >= QUIET_ZONE && x < n + QUIET_ZONE && y < n + QUIET_ZONE
      row.push(inside && !!code.modules.get(y - QUIET_ZONE, x - QUIET_ZONE))
    }
    rows.push(row)
  }
  return rows
}
