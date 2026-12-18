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
app makers, but anyone with a free LG developer account can use it. There is no LG setting like
Google TV's "unknown sources": an app gets onto an LG TV only from LG's app store or from a computer
through Developer Mode. So you need a computer **once**.

There are two ways. Pick the first one unless you like typing commands.

- **The easy way (clicks, no commands):** a free program, **webOS Dev Manager**, puts the
  **Homebrew Channel** on the TV. That is a small app store for apps outside LG's store. You add
  BoschTV's list to it once, and from then on you install and update BoschTV **on the TV, with the
  remote**, much like Downloader on Google TV. See "The easy way" below.
- **The command-line way:** you send the `boschtv-lg.ipk` file to the TV with LG's own tools
  (Parts 1 to 4 further down).

Both are community or developer tools, not LG's app store. Both need Developer Mode, and Developer
Mode has to be extended now and then (see "Keep it working").

## Questions people ask first

**Do I need a computer every time?** The easy way: only once, to put Homebrew Channel on the TV.
After that you install and update BoschTV on the TV. The command-line way: for installing and for
every update. Watching never needs the computer.

**What happens when the Developer Mode session ends?** Developer Mode is switched off and LG
removes the apps you installed with it, BoschTV included. Your login and list in it are gone too.
You then switch Developer Mode on again and install again (Parts 1 and 3). You can avoid this by
pressing **EXTEND** in the Developer Mode app in time (see "Keep it working").

**Can I use one LG account for two TVs?** Not at the same time. LG's staff wrote on LG's developer
forum that with one account on several TVs, only the TV you signed in to last keeps its session,
and that you need one account per TV.

**How old may my TV be?** The app is built for webOS 4 and newer (LG TVs from 2018 on). LG's
Developer Mode app needs webOS 3 or newer. None of these years has been tried on a real TV.

## The easy way: Dev Manager and Homebrew Channel

**[Not tried on a real TV yet]** for every step in this section. webOS Dev Manager and Homebrew
Channel are made by the "webOS Homebrew" community, not by LG and not by this project. The screen
names below come from their published pages and source code; your version may word them a little
differently.

What you need: the TV, a computer (Windows 10 or newer, macOS or Linux) on the same home network,
a free LG developer account, your IPTV login, and about 30 minutes. No Node.js and no terminal.

### Step 1: switch on Developer Mode on the TV

Do [Part 1](#part-1-switch-on-developer-mode-on-the-tv) below (about 10 minutes). Keep the Developer
Mode app open afterwards, with **Key Server** on, and keep the TV's **IP address** and the
6-character **passphrase** at hand.

### Step 2: connect webOS Dev Manager to the TV

1. On the computer, download webOS Dev Manager from
   https://github.com/webosbrew/dev-manager-desktop/releases/latest (under **Assets**):
   - Windows: the file ending in `_x64_en-US.msi`
   - Mac: the file ending in `_universal.dmg`
   - Linux: the `.deb` (Ubuntu, Debian) or the `.AppImage` (other Linux)
2. Install it and open it. On a Mac, if it will not open the first time, right-click it in
   **Applications** and choose **Open**.
3. Add your TV: give it a name (anything, like `Living room`), the TV's **IP address**, and the
   **passphrase** from the Developer Mode app. If it asks for more, the port is `9922` and the user
   is `prisoner`; these are the same for every LG TV.
4. Dev Manager now shows your TV and its apps.

### Step 3: put Homebrew Channel on the TV

In Dev Manager, open the list of apps from the webOS Homebrew repository, find **Homebrew Channel**
and install it. It appears in the TV's app row.

(You can also skip Homebrew Channel: download `boschtv-lg.ipk` from
https://github.com/boschtv/boschtv/releases/latest/download/boschtv-lg.ipk and install that file
with Dev Manager's install button. Updates then also need the computer.)

### Step 4: add BoschTV's list and install BoschTV, on the TV

1. On the TV, open **Homebrew Channel**.
2. Open its **Settings**, choose **Add repository**, and type this address with the remote
   (it is long; type it carefully, everything in lower case):

   ```
   https://raw.githubusercontent.com/boschtv/boschtv/main/docs/install/lg.json
   ```

   Then press **Add repository**.
3. Go back to the list of apps. **BoschTV** is now in it. Open it and press **Install**.
4. Open BoschTV from the TV's app row and log in (Part 4 below).

Typing the address with the remote is the slowest part. If you have the command-line tools set up
(Part 3, steps 1 and 2), this opens Homebrew Channel with the address already filled in:

```sh
ares-launch --device mytv org.webosbrew.hbchannel -p '{"launchMode":"addRepository","url":"https://raw.githubusercontent.com/boschtv/boschtv/main/docs/install/lg.json"}'
```

### Updates, the easy way

BoschTV looks for a new version itself, like the Google TV app. When there is one, it shows "BoschTV
x is here" when you open it (and a dot on Settings). Press **Update now**: it downloads the new
version and the TV installs it. BoschTV closes while that happens; open it again afterwards.
**[Not tried on a real TV yet]**. You can also look yourself: Settings → App → **Check for updates**.

If the TV does not let BoschTV install it, the window says so and offers **Open Homebrew Channel**.
There, open **BoschTV**; when there is a newer version the button says **Update**. Press it. No
computer needed. (A new version shows up there shortly after it is
released.)

### What can go wrong

- *Dev Manager cannot connect:* check the IP address and passphrase, that the computer and TV are on
  the same network, and that **Key Server** is on in the Developer Mode app.
- *"An error occured while downloading some repositories":* the address was mistyped. In Homebrew
  Channel's Settings, select the wrong address to remove it, and add it again.
- *BoschTV is not in the list:* go back to the list once more, or close Homebrew Channel and open it
  again.
- *Everything is gone after a few weeks:* the Developer Mode session ran out. See "Keep it working".

## The command-line way

The rest of this guide is the way with LG's own command-line tools. Part 1 (Developer Mode) and
Part 4 (log in) are the same for the easy way.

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

If the link answers "Not Found", the newest release was made without this file. Use way B, or wait
for the next release.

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
- webOS Dev Manager can make a script that renews the session on a schedule (its README calls it
  "Scheduled Developer Mode renewal"; the script needs `curl`, `jq` and `ssh`, so it is for
  computers that are on all the time). It is not LG's and was not tried here.
- When the session has run out, Homebrew Channel is gone too. Do the easy way again from Step 1;
  BoschTV's list then has to be added again.

## Update

The easy way: press **Update now** when BoschTV offers a new version, or open Homebrew Channel on the
TV and press **Update** on BoschTV (see "Updates, the easy way"). The command-line way:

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
- webOS Dev Manager (community, not LG), README and release v1.99.21 (download files per system,
  "Scheduled Developer Mode renewal"): https://github.com/webosbrew/dev-manager-desktop
- Homebrew Channel (community, not LG), README and source code of version 0.8.0 (Settings, "Add
  repository", the `addRepository` launch, the list format it reads, "Install" and "Update"):
  https://github.com/webosbrew/webos-homebrew-channel
- The local help of LG's tools 3.2.6 (`ares-install --help`, `ares-setup-device --help`,
  `ares-launch --help`), read on this Mac.
