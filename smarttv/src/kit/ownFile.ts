import type { Starter } from '../boot/versions'

/** The Samsung starter (boot/boot.ts); undefined on every other device. */
export const starter = (): Starter | undefined =>
  typeof window === 'undefined' ? undefined : (window as unknown as { boschtvStarter?: Starter }).boschtvStarter

/** The address of a file that comes with the app. On Samsung it may have been downloaded with a newer version. */
export function ownFile(path: string): string {
  const s = starter()
  return s ? s.file(path) : path
}
