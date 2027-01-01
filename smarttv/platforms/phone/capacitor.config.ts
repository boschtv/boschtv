import type { CapacitorConfig } from '@capacitor/cli'

// The app has its own copy of the build and its own connections (player/). To see changes at once while
// developing, the page can come from this Mac instead: CAP_SERVER_URL=http://192.168.1.10:5190 npx cap copy ios.
const url = process.env.CAP_SERVER_URL

const config: CapacitorConfig = {
  appId: 'nl.boschtv.phone',
  appName: 'BoschTV',
  webDir: '../../dist/phone',
  backgroundColor: '#0A0D22',
  ios: { contentInset: 'never' },
  ...(url ? { server: { url, cleartext: true } } : {}),
}

export default config
