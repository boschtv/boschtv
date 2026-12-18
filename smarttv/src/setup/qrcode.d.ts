// The part of the `qrcode` package (npm, MIT) that src/setup/Qr.ts uses: its encoder without the
// drawing, the server code and the command line.
declare module 'qrcode/lib/core/qrcode.js' {
  export interface QrSegment {
    data: string
    mode: 'numeric' | 'alphanumeric' | 'byte'
  }
  export interface QrCode {
    modules: { size: number; get(row: number, col: number): number | boolean }
    version: number
    maskPattern: number
  }
  export function create(data: string | QrSegment[], options?: { errorCorrectionLevel?: 'L' | 'M' | 'Q' | 'H' }): QrCode
}
