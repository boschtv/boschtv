# Install BoschTV on an LG TV (webOS)

> **Not tried on a real LG TV yet.** The LG app has only run on a laptop: in a desktop browser and
> in LG's webOS TV Simulator. Building the package was done on a Mac on 2026-12-18. Everything that
> happens on the TV itself has never been tried.
>
> Steps marked **[Not tried on a real TV yet]** follow LG's own developer pages, but nobody on this
> project has done them on an LG TV. Steps marked **[Done on a laptop]** were run here.
>
> If you try it, please open an issue on GitHub and say what happened.

BoschTV is a player. It has no channels, films or series. You need your own IPTV subscription
(server address, username and password). Your login, history and list stay on the TV.

## How this works, in short

LG lets you put your own apps on your TV through its free **Developer Mode** app. It is meant for
app makers, but anyone with a free LG developer account can use it. You build the BoschTV package on
your computer and send it to the TV over your home network.

Every release of the project carries a ready-made LG package, `boschtv-lg.ipk`. You download it
(Part 2) and send it to the TV with LG's own command-line tools (Part 3). **No release carries this
file yet:** until the next release is published, the download link answers "Not Found". Then you
build the package yourself (Part 2, way B; a few commands that you copy and paste) or wait for the
next release. A ready-made file only saves you the build: it has not been tried on a real TV either.

## Questions people ask first

**Do I need a computer every time?** For installing and for every update: yes. LG's tools run on a
computer and talk to the TV over the network. Watching does not need the computer.
Some people use **webOS Dev Manager** (a free desktop program from the "webOS Homebrew" community,
for Windows, macOS and Linux) instead of typing commands. It is not made by LG, and it was not tried
here.

**What happens when the Developer Mode session ends?** Developer Mode is switched off and LG
removes the apps you installed with it, BoschTV included. Your login and list in it are gone too.
You then switch Developer Mode on again and install again (Parts 1 and 3). You can avoid this by
pressing **EXTEND** in the Developer Mode app in time (see "Keep it working").

**Can I use one LG account for two TVs?** Not at the same time. LG's staff wrote on LG's developer
forum that with one account on several TVs, only the TV you signed in to last keeps its session,
and that you need one account per TV.

**How old may my TV be?** The app is built for webOS 4 and newer (LG TVs from 2018 on). LG's
Developer Mode app needs webOS 3 or newer. None of these years has been tried on a real TV.

## What you need

- An LG TV with webOS, connected to the internet. **[Not tried on a real TV yet]**
- A computer on the **same home network** as the TV (same router; Wi-Fi or cable both fine).
  The build scripts are written for **macOS or Linux**. Windows was not tried; it may work inside
  WSL (Windows' built-in Linux).
- On the computer: **Node.js 20** or newer (the free JavaScript runtime, from https://nodejs.org; it
  includes `npm`). LG's tools need it to send the package to the TV. To build the package yourself
  you need **Node.js 22** or newer; the build was done here with Node.js 26.
- The package: the `boschtv-lg.ipk` download (Part 2, way A), or the BoschTV source code to build it
  yourself (Part 2, way B).
- A free **LG Developer account**, made at https://webostv.developer.lge.com. No fee was found.
- Your IPTV login.
- Time: about an hour the first time, about 10 minutes for an update.

## Part 1: switch on Developer Mode on the TV

1. Make a free account at https://webostv.developer.lge.com. You sign in with its e-mail address
   and password on the TV in step 5.
2. On the TV, open LG's app store (called **Apps** or **LG Content Store**, depending on the year).
   **[Not tried on a real TV yet]**
3. Search for **Developer Mode** and install it. **[Not tried on a real TV yet]**
4. Open the **Developer Mode** app from the TV's app row. **[Not tried on a real TV yet]**
5. Sign in with your LG developer e-mail address and password. **[Not tried on a real TV yet]**
6. Switch **Dev Mode Status** on. The TV restarts. **[Not tried on a real TV yet]**
7. Open the **Developer Mode** app again. Switch **Key Server** on.
   **[Not tried on a real TV yet]**
8. Leave this screen open. Write down two things you see there:
   - the TV's **IP address** (its address on your home network, four numbers with dots, like
     `192.168.1.50`); if the app does not show it, look in the TV's network settings;
   - the **passphrase**: 6 characters at the bottom left. Upper and lower case matter.
   - The **Remain Session** field shows how long Developer Mode stays on.

What can go wrong:
- *The app asks you to sign in again and again:* the same account may be signed in on another TV.
  Only the last TV keeps its session.
- *You cannot find Developer Mode in the store:* the TV may be too old (before webOS 3) or the
  store may not offer it in your country. **[Not tried on a real TV yet]**

## Part 2: get the package

You need one file, the LG package (`.ipk`). Choose way A or way B.

### Way A: download it

Download `boschtv-lg.ipk` from
https://github.com/boschtv/boschtv/releases/latest/download/boschtv-lg.ipk (or from the newest
release on the project's GitHub page, under Assets). It holds the app and its small helper service.
Note the folder you saved it in (for example `Downloads`). Then go on with Part 3.

If the link answers "Not Found", no release carries the file yet. Use way B, or wait for the next
release.

### Way B: build it yourself

All of this happens in a terminal (on a Mac: the **Terminal** app).

1. Download the BoschTV source code. On the project's GitHub page choose **Code → Download ZIP**
   and unpack it, or use `git clone`. Open a terminal in the unpacked folder.
2. Install the app's building blocks and build the LG package: **[Done on a laptop]**

   ```sh
   cd smarttv
   npm ci
   (cd platforms/webos && npm ci)
   npm run package -- webos
   ```

   - `npm ci` downloads what the build needs. The second one also downloads LG's own command-line
     tools (`@webos-tools/cli`), so you do not need to install them separately.
   - The last command builds the app and ends with `Success` and a list of the files inside.
3. The package is now in `smarttv/dist/`, named like `nl.boschtv.tv_2.32.3_all.ipk`
   (the numbers are the version). **[Done on a laptop]**

What can go wrong:
- *`npm: command not found`:* Node.js is not installed. Install it from https://nodejs.org and open
  a new terminal.
- *An error about the Node.js version:* use Node.js 22 or newer.
- *On a Mac, errors about certificates while downloading:* this happened on the project's own Mac.
  Run `export NODE_EXTRA_CA_CERTS=/etc/ssl/cert.pem` in the terminal and try again.
- LG's own page still recommends Node.js 14 to 16 for its tools, but version 3.2.6 of the tools, the
  one used here, itself asks for Node.js 20 or newer. The package was built here with Node.js 26 and
  LG's tools 3.2.6 without trouble. Whether sending it to a TV works with that version was not
  tried. **[Not tried on a real TV yet]**

## Part 3: connect the computer to the TV and install

Keep the Developer Mode app open on the TV with **Key Server** on.

The commands below start with `ares-`. They are LG's own command-line tools. How you start them
depends on how you got the package in Part 2:

- **Way A (download):** install LG's tools once, with `npm install -g @webos-tools/cli@3.2.6` (the
  version this project uses). Open a new terminal afterwards. Then type the commands exactly as
  shown, from any folder. If `npm` refuses with a permissions error, see LG's "CLI Installation"
  page (under Sources).
- **Way B (built yourself):** the tools were installed by `npm ci` in Part 2. Go to the
  `smarttv/platforms/webos` folder (from the `smarttv` folder: `cd platforms/webos`) and put `npx `
  in front of every command, for example `npx ares-device --system-info --device mytv`.

1. Tell LG's tools where your TV is. Replace `192.168.1.50` with your TV's IP address. `mytv` is a
   name you choose. **[Not tried on a real TV yet]**

   ```sh
   ares-setup-device --add mytv -i "host=192.168.1.50" -i "port=9922" -i "username=prisoner" -i "default=true"
   ```

   (`9922` and `prisoner` are fixed values from LG; they are the same for every TV.)
2. Get the TV's key. The command asks for the passphrase: type the 6 characters from the TV.
   **[Not tried on a real TV yet]**

   ```sh
   ares-novacom --device mytv --getkey
   ```

3. Check the connection. It should print facts about the TV (model, webOS version).
   **[Not tried on a real TV yet]**

   ```sh
   ares-device --system-info --device mytv
   ```

4. Install BoschTV. LG's tools print `Success` when it worked. **[Not tried on a real TV yet]**

   Way A: use the path of the file you downloaded, for example (Mac or Linux, file in `Downloads`):

   ```sh
   ares-install --device mytv ~/Downloads/boschtv-lg.ipk
   ```

   Way B: use the file name from Part 2 (you are in `smarttv/platforms/webos`):

   ```sh
   npx ares-install --device mytv ../../dist/nl.boschtv.tv_2.32.3_all.ipk
   ```

5. Start it, from the computer or from the TV's app row. **[Not tried on a real TV yet]**

   ```sh
   ares-launch --device mytv nl.boschtv.tv
   ```

What can go wrong:
- *The connection times out:* check the IP address, that the computer and TV are on the same
  network, and that **Key Server** is on.
- *The passphrase is refused:* type it again exactly, upper and lower case as shown.
- *The install fails:* switch Developer Mode off and on in the Developer Mode app, and try again.
  **[Not tried on a real TV yet]**

## Part 4: log in

1. Open **BoschTV** on the TV. **[Not tried on a real TV yet]**
2. Either type the server address, username and password with the remote, or scan the **QR code**
   on the login screen with your phone (on the same Wi-Fi as the TV). The QR code opens a page that
   the TV itself serves on your home network; you type the login on the phone and it goes to the TV.
   **[Not tried on a real TV yet]**: the QR login on LG is finished in code and was tested on a
   laptop, but it has never run on an LG TV.
3. The first time, the app reads your provider's catalog. That takes a minute or two.

What can go wrong:
- *"That didn't work" after the login:* the provider may refuse calls from a TV app. The LG app has
  a built-in helper for this (a small service inside the package that passes the provider's answer
  on). Whether it is needed and whether it works on a real TV is not known yet.
  **[Not tried on a real TV yet]**
- *No QR code on the login screen:* the TV did not report a network address to the app. Type the
  login with the remote instead.

## Keep it working

- **Extend the session in time.** Open the Developer Mode app now and then, look at
  **Remain Session**, and press **EXTEND** (the TV must be online). LG's page says the session is
  "for a limited time" and gives no number; LG's staff wrote on LG's developer forum that the
  maximum is now **1000 hours** (about 6 weeks). Once it has run out, you **cannot** extend it any
  more. **[Not tried on a real TV yet]**
- You can also extend it from the computer (started as in Part 3), as LG's staff
  suggested on the forum: **[Not tried on a real TV yet]**

  ```sh
  ares-launch --device mytv com.palmdts.devmode -p "extend=true"
  ```

- **When it runs out:** after the next restart Developer Mode is off, BoschTV disappears from the TV,
  and its saved login and list are gone. Do Part 1 (steps 4 to 8) and Part 3 again, then log in.
- **No internet:** LG switches Developer Mode off after the TV has restarted ten times without a
  network connection. The result is the same as above.
- **One account, one TV:** signing in to the Developer Mode app on another TV ends the session on
  the first one.
- Some community tools renew the session on a schedule (webOS Dev Manager can make a script for
  it). They are not LG's and were not tried here.

## Update

There is no automatic update on LG. To get a new version:

1. Get the newer package: download `boschtv-lg.ipk` again (Part 2, way A; the link always gives
   the newest release), or download the newer source code and build again (Part 2, way B).
2. Install the new package with step 4 of Part 3, the same way as the first time. Steps 1 to 3 are only needed again if the
   TV's IP address changed or Developer Mode was switched off.

Your login and list may be lost on an update. LG's own sample documentation says that data of
packaged apps is deleted when the app is updated or removed. Whether that is so on your TV is not
known yet. If it happens, log in again. **[Not tried on a real TV yet]**

## Remove

Started as in Part 3: **[Not tried on a real TV yet]**

```sh
ares-install --device mytv --remove nl.boschtv.tv
```

You can also remove it on the TV like any other app (long press on the tile, or the app
row's edit mode). **[Not tried on a real TV yet]** Switching Developer Mode off removes it as well.

## Where your data goes

- Your login, history and list are kept in the app's storage on the TV only.
- The app talks to your provider, to TMDB (posters, descriptions), to TheIntroDB and IntroDB (skip
  times). Nothing goes to this project.
- Your LG developer account is only used by LG's Developer Mode app; BoschTV never sees it.

## Store version?

BoschTV is not in LG's app store. A store listing needs LG's review on a real TV first.

## Sources

Read on 2026-12-18:

- LG webOS TV Developer, "App Testing with Developer Mode App" (install, Dev Mode Status, Key
  Server, 6-character passphrase, Remain Session, EXTEND, apps removed on expiry, ten restarts
  without network, port 9922 and user `prisoner`):
  https://webostv.developer.lge.com/develop/getting-started/developer-mode-app
- LG webOS TV Developer, "CLI Installation" (`@webos-tools/cli`, recommended Node.js 14.15.1 to
  16.20.2, macOS/Windows/Linux 64-bit): https://webostv.developer.lge.com/develop/tools/cli-installation
- LG webOS TV Developer, "CLI Developer Guide" (`ares-setup-device --add`, `ares-novacom --getkey`,
  `ares-install`, `--remove`, `ares-launch`): https://webostv.developer.lge.com/develop/tools/cli-dev-guide
- LG webOS TV developer forum, answer by LG staff: "The maximum Developer Mode session time is now
  1000 hours", and the `ares-launch com.palmdts.devmode -p extend=true` command:
  https://forum.webostv.developer.lge.com/t/whats-the-way-to-extend-dev-time-with-webos-cli/28033
- LG webOS TV developer forum, answer by LG staff (only the last TV signed in keeps its session; one
  account per TV): https://forum.webostv.developer.lge.com/t/developer-mode-keeps-login-me-out-before-999h-run-out/6428
- LG sample documentation on web storage (data deleted on update or removal):
  https://github.com/webOS-TV-app-samples/WebStorage (from the earlier research in
  `smarttv/platforms/webos/README.md`; not re-read today)
- webOS Dev Manager (community, not LG): https://github.com/webosbrew/dev-manager-desktop
- The local help of LG's tools 3.2.6 (`ares-install --help`, `ares-setup-device --help`,
  `ares-launch --help`), read on this Mac.
