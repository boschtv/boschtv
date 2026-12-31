import { expect, it } from 'vitest'
import { deviceName, nameOf } from './deviceName'

it('says what kind of device it is', () => {
  const phone = (os: string) => nameOf('phone', { model: 'Phone', os })
  expect(nameOf('webos', { model: 'OLED55C1', os: 'webOS 6.0' })).toBe('OLED55C1 (LG TV)')
  expect(nameOf('webos', { model: 'LG TV', os: 'webOS' })).toBe('LG TV')
  expect(nameOf('tizen', { model: 'QE55Q80', os: 'Tizen 5.0' })).toBe('QE55Q80 (Samsung TV)')
  expect(nameOf('vidaa', { model: 'H55A7', os: 'VIDAA 4.0' })).toBe('H55A7 (VIDAA TV)')
  expect(nameOf('titanos', { model: 'Philips 55PUS8510/12', os: 'Titan OS 3.0' })).toBe('Philips 55PUS8510/12 (Titan OS TV)')
  expect(nameOf('titanos', { model: 'Titan OS TV', os: 'Titan OS' })).toBe('Titan OS TV')
  expect(nameOf('desktop', { model: 'Mac', os: 'macOS 15.1' })).toBe('Mac (macOS)')
  expect(nameOf('desktop', { model: 'Windows PC', os: 'Windows 10.0' })).toBe('Windows PC (Windows)')
  expect(phone('Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15')).toBe('iPhone (iOS)')
  expect(phone('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15')).toBe('iPad (iOS)')
  expect(phone('Mozilla/5.0 (Linux; Android 14; Pixel 8 Build/AP1A.240505.004; wv) AppleWebKit/537.36')).toBe('Pixel 8 (Android)')
  expect(phone('Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36')).toBe('Phone (Android)')
})

it('keeps the kind of a long name', () => {
  const name = deviceName('A television with a very long name that goes on', 'Samsung TV')
  expect(name.length).toBeLessThanOrEqual(40)
  expect(name).toMatch(/ \(Samsung TV\)$/)
})
