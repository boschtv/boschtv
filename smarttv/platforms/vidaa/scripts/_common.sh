# Shared settings for the VIDAA scripts. Source this file.
set -eu
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT="$(cd "$HERE/.." && pwd)"
CACHE="$ROOT/.cache"
CHROME="/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"
# Node on this Mac needs this for HTTPS (certificate quirk).
export NODE_EXTRA_CA_CERTS="${NODE_EXTRA_CA_CERTS:-/etc/ssl/cert.pem}"
HTTP_PORT=8195
HTTPS_PORT=8196
SAMPLE_PORT=8197
DEBUG_PORT=9227
# User agents copied from the VIDAA guide (rev 2.3.5, section 3.4) and a 2023+ one from DeviceAtlas.
# u4 = 2020 firmware, Chromium 77. u6 = Chromium 88 (GitHub report, no full UA known: the u4 string with 88).
# u9 = VIDAA 9.0 firmware, Chromium 111.
ua_for() {
  case "$1" in
    u4) echo 'Mozilla/5.0 (Linux armv7l) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/77.0.3865.120 Safari/537.36 OPR/46.0.2207.0 OMI/4.20.2.31.Catcher3.21 Model/Hisense-MT9602 VIDAA/4.0(Hisense;SmartTV;HU40E5600FFWV;MTK9602/V0000.01.00F.K0106;HD)' ;;
    u6) echo 'Mozilla/5.0 (Linux armv7l) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/88.0.4324.150 Safari/537.36 OPR/46.0.2207.0 Model/Hisense-MTK9602 VIDAA/6.0(Hisense;SmartTV;HE55A7000;MTK9602/V0000.06.00A.N0000;UHD)' ;;
    u9) echo 'Mozilla/5.0 (Linux; ) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/111.0.5563.146 Safari/537.36 VIDAA/9.0 Model/VIDAA-MTK9603 (Hisense;SmartTV;65E70LEVS;MTK9603/V0000.09.09R.P0930;UHD)' ;;
    *) echo "unknown --ua $1 (use u4, u6 or u9)" >&2; exit 2 ;;
  esac
}
