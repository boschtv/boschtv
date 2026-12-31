# BoschTV on a Titan OS TV (Philips, JVC, Sharp)

> **Not tried on a real Titan OS TV yet.** The Titan OS version has only run on a laptop, in Google Chrome
> pretending to be such a TV. Titan OS has no simulator.
>
> Steps marked **[Not tried on a real TV yet]** come from Titan OS's own guide. Steps marked
> **[Done on a laptop]** were run here.
>
> If you only want BoschTV on such a TV today, the honest advice is: plug a Google TV stick (for example a
> Chromecast with Google TV) into the TV and follow [google-tv.md](google-tv.md). That works and is used
> every day.

BoschTV is a player. It has no channels, films or series. You need your own IPTV subscription
(server address, username and password). Your login, history and list stay on the TV.

Some Philips TVs from 2025 and earlier run Google TV instead. Then you do not need this page: use [google-tv.md](google-tv.md).

## Why Titan OS is different

- **A Titan OS app is a web page.** The TV opens an address on the internet full screen. There is no file to
  install. So the BoschTV files must be on a web server that you control, and stay there at the same address.
  This project does not offer such a server.
- **You cannot open your own address on the TV just like that.** It takes Titan OS's test app, DevView, and a
  partner account that Titan OS has approved for it.
- **Many providers may not work.** A web page may normally only read answers from servers that allow it (browsers
  call this "CORS"), and most IPTV providers do not. Titan OS does not say what its TVs do. On a
  laptop, Chrome blocked the login call to a test provider that does not allow it. On LG and Samsung the
  app has ways around this; here it has none. **[Not tried on a real TV yet]**
- If the page is on an `https://` address, a browser also blocks plain `http://` calls, which many providers use.
- **Some films may not play.** MKV files and DTS sound are not on Titan OS's list of supported formats, and
  subtitles inside a file are not passed to apps. Downloaded subtitles are.

## What would be needed to try it

Only for people who want to help test, and who are comfortable running a web server.

- A TV with Titan OS, or a Philips TV from 2020 to 2022 with Saphi.
- A web host you control. If the address changes later, the app loses everything it saved.
- A partner account at https://partners.titanos.tv, with access to DevView. Titan OS has to approve that, and
  it can take long.
- Your IPTV login.

### Step 1: get the files

**Way A: download it.** Every release carries the files as `boschtv-titanos.zip`:
https://github.com/boschtv/boschtv/releases/latest/download/boschtv-titanos.zip . If the link answers "Not
Found", the newest release was made before the file was added: use way B or wait for the next release.

**Way B: build it yourself.** You need Node.js 22 or newer (https://nodejs.org) and Python 3. Download the source
code (on GitHub: **Code → Download ZIP**), unpack it, open a terminal in that folder: **[Done on a laptop]**

```sh
cd smarttv
npm ci
npm run package -- titanos
```

The result is `smarttv/dist/titanos-hosting.zip`, with the same content as the download.

Unzip it into a folder on your web host. Note the address, for example `https://example.org/boschtv/`.

### Step 2: open it on the TV

**[Not tried on a real TV yet]**

1. In the Partner Portal, ask for access to DevView and wait for the approval.
2. Add your address to the Sandbox in the portal.
3. On the TV, open the **DevView** app (on Philips TVs from 2020 to 2022 it is in the App Gallery).
4. In the portal, under Device Management, pair the TV with the code DevView shows.
5. Open BoschTV from DevView.

### Step 3: log in

Type the server address, username and password with the remote. There is no QR code for logging in with your
phone here: a web page cannot run the small server the phone page needs. **[Not tried on a real TV yet]**

If the login ends with "That didn't work", your provider most likely does not allow calls from a web page. The
app cannot work around that on Titan OS.

## Update

Unzip the newest `boschtv-titanos.zip` over the files on your host. The TV loads them the next time the app opens.
Your saved data stays, as long as the address is exactly the same. **[Not tried on a real TV yet]**

## Remove

Remove the address from the Sandbox in the Partner Portal. **[Not tried on a real TV yet]**

## Where your data goes

- Your login, history and list are kept in the TV's browser storage, under your host's address. They are not sent
  to your host or to this project.
- The app talks to your provider, to TMDB (posters, descriptions), to TheIntroDB and IntroDB (skip times). Your web
  host only serves the app's files. The app does not use Titan OS's own toolkit, which would send reports to them.

## Sources

Titan OS's guide, https://docs.titanos.tv, read on 2026-12-31: "Get your app on Titan OS", "Testing your app",
"Debugging your app", "Media Specifications", "Device Specifications", "Navigation". What was checked and what is
open: [the Titan OS notes](../../smarttv/platforms/titanos/README.md).
