# Shared settings for the Titan OS scripts. Source this file.
set -eu
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT="$(cd "$HERE/.." && pwd)"
CACHE="$ROOT/.cache"
CHROME="/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"
# Node on this Mac needs this for HTTPS (certificate quirk).
export NODE_EXTRA_CA_CERTS="${NODE_EXTRA_CA_CERTS:-/etc/ssl/cert.pem}"
HTTP_PORT=8205
HTTPS_PORT=8206
DEBUG_PORT=9237
# User agents from docs.titanos.tv, "User Agent"; the firmware and the Philips model number are filled in.
# saphi is put together from the fragments given there for the Philips sets of 2021 (Chrome 84).
ua_for() {
  case "$1" in
    philips) echo 'Mozilla/5.0 (Linux armv7l) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.4147.62 Safari/537.36 OPR/46.0.2207.0 OMI/4.24, TV_NT72690_2025_4K /051.002.075.001 (Philips, 55PUS8510/12, wired) CE-HTML/1.0 NETTV/4.6.0.8 SignOn/2.0 SmartTvA/5.0.0 TitanOS/3.0 en Ginga' ;;
    jvc) echo 'Mozilla/5.0 (Linux ) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.6261.128 Safari/537.36 OMI/4.24.3.93.MIKE.227 Model/Vestel-MB190 VSTVB MB100 FVC/9.0 (VESTEL; MB190; ) HbbTV/1.7.1 (+DRM; VESTEL; MB190; 0.9.0.0; ; _TV__2025;) TitanOS/3.0 (Vestel MB190 VESTEL) SmartTvA/3.0.0' ;;
    sharp) echo 'Mozilla/5.0 (Linux armv7l) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/112.0.4147.62 Safari/537.36 OPR/46.0.2207.0 OMI/4.24, TV_NT72690_2025_2K/051.002.075.001 (Sharp, 2T-C40JF2x55E, wireless) CE-HTML/1.0 NETTV/4.6.0.8 SignOn/2.0 SmartTvA/5.0.0 WhaleTV/2.0 TitanOS/3.0 en Ginga' ;;
    saphi) echo 'Mozilla/5.0 (Linux armv7l) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/84.0.4147.62 Safari/537.36 OPR/46.0.2207.0 OMI/4.20, TV_NT72671_2021/051.002.075.001 (Philips, 50PUS7506/12, wireless) CE-HTML/1.0 NETTV/4.6.0.8 SignOn/2.0 SmartTvA/5.0.0 en' ;;
    *) echo "unknown --ua $1 (use philips, jvc, sharp or saphi)" >&2; exit 2 ;;
  esac
}
