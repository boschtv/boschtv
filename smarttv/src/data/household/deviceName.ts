/** As much as the server takes. */
export const MAX_DEVICE_NAME = 40

/** What a device is called in "Your devices": [model], with [kind] of device it is always readable. */
export function deviceName(model: string, kind: string): string {
  const name = model.trim()
  if (name === '' || name.toLowerCase() === kind.toLowerCase()) return kind
  return name.slice(0, MAX_DEVICE_NAME - kind.length - 3).trim() + ' (' + kind + ')'
}

/** The same, from what the platform says about itself ([os] is a browser's own description on a phone). */
export function nameOf(platform: string, device: { model: string; os: string }): string {
  const { model, os } = device
  switch (platform) {
    case 'webos':
      return deviceName(model, 'LG TV')
    case 'tizen':
      return deviceName(model, 'Samsung TV')
    case 'vidaa':
      return deviceName(model, 'VIDAA TV')
    case 'titanos':
      return deviceName(model, 'Titan OS TV')
    case 'desktop':
      return deviceName(model, /mac/i.test(os) ? 'macOS' : /windows/i.test(os) ? 'Windows' : 'Linux')
    case 'phone': {
      if (/android/i.test(os)) {
        // "(Linux; Android 14; Pixel 8 Build/…)"; newer browsers only say "K".
        const it = /Android [^;)]*; ([^;)]+?)(?: Build\/[^;)]*)?[;)]/.exec(os)
        return deviceName(it && it[1]!.length > 1 ? it[1]! : 'Phone', 'Android')
      }
      // An iPad says it is a Mac.
      return deviceName(/iPhone/.test(os) ? 'iPhone' : 'iPad', 'iOS')
    }
    default:
      return deviceName(model, 'Browser')
  }
}
