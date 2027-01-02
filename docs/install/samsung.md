# Install BoschTV on a Samsung TV (Tizen)

BoschTV is a player. It has no channels, films or series. You need your own IPTV subscription
(server address, username and password). Your login stays on the TV. So do your history and list, unless you choose to
use them on your other devices too (see "Where your data goes").

## How this works, in short

Samsung lets app makers put their own apps on a TV in **Developer mode**. Anyone with a free
Samsung account can do it. Samsung TVs have no setting like Google TV's "unknown sources", so an app
from outside Samsung's store always comes in through Developer mode, from another device on your
home network.

The app must be **signed** (sealed with a digital certificate) for **your TV**. Each Samsung TV has
its own ID number, the **DUID** (Unique Device ID), and a TV refuses an app whose certificate does not
list its own DUID. That is why the ready-made Samsung file, `boschtv-samsung.wgt`, is **not signed**:
a package signed for one TV does not install on another.

There are two ways. Pick the first one unless you like typing commands.

- **The easy way (clicks, no commands):** the free program **Apps2Samsung** finds the TV, makes the
  certificate after one Samsung sign-in, signs `boschtv-samsung.wgt` and installs it. It runs on a
  computer, and also on an **Android phone or iPhone**, so you may not need a computer at all.
  See "The easy way" below.
- **The command-line way:** Samsung's own developer tool, **Tizen Studio**, on a computer
  (Parts 1 to 6 further down). One to two hours the first time.

## Questions people ask first

**Which Samsung TVs?** The app is set to Tizen 5.0 and newer: Samsung TVs from **2019** on. Samsung's
pages do not list which model years have Developer mode; community installers say every Tizen TV
from 2015 on, and not the older "Orsay" TVs from before 2015.

**Does the app stay on the TV?** Not known. Samsung's own FAQ says: "Applications installed to a TV
through the Tizen Studio are uninstalled when the TV is switched off", and also when the TV is
disconnected from Tizen Studio, and calls this "the intended platform behavior". Community
installers that people use for other apps are built on the idea that the app stays, but no report
could be checked here. If Samsung's FAQ is right for your TV, you would have to install again after
every time the TV is fully switched off.

**Does the certificate expire?** Yes, certificates have an end date, but Samsung's pages do not say
how long a TV certificate lasts. After it expires you make a new one and install again. Whether an
app already on the TV stops working at that moment is not known.

**Are there easier installers?** Yes: Apps2Samsung, below ("The easy way"). It is made by the
community, not by Samsung. Docker images such as
`nbubash/tizen-wgt-install` do the same from a command line. They all still need Developer mode,
and the same limits apply.

## The easy way: Apps2Samsung

Apps2Samsung is made by the
community, not by Samsung and not by this project. The screen names below come from its published
pages (version 3.3.3); your version may word them a little differently.

What you need: the TV (2019 or newer for BoschTV), a computer (Windows, macOS or Linux) **or** an
Android phone or iPhone on the same home network, a free Samsung account
(https://account.samsung.com), your IPTV login, and about 30 minutes.

### Step 1: get Apps2Samsung and the BoschTV file

1. Download Apps2Samsung from https://github.com/Apps2Samsung/Apps2Samsung/releases/latest (under
   **Assets**, the file for your computer, or for an Android phone the file that ends in `android.apk`). Take
   the version marked stable, not the beta. On an iPhone it goes through SideStore, which needs a computer
   and a cable once: [how to](https://github.com/Apps2Samsung/Apps2Samsung#iphone).
2. Download `boschtv-samsung.wgt` on the **same** device:
   https://github.com/boschtv/boschtv/releases/latest/download/boschtv-samsung.wgt
3. Turn on the TV and open Apps2Samsung, on the same Wi-Fi as the TV. It finds your TV by itself
   (nothing has to be on the TV yet) and says that Developer Mode is off. Press **Fix Developer Mode**. Under **Enter this IP address** it shows the
   number you type on the TV in Step 2. Leave this screen open.

If Apps2Samsung does not show the number, look it up on the device that runs it. It looks like
`192.168.1.20`:

- **Android phone:** Settings, Wi-Fi (sometimes under Network or Connections), tap the network you are
  connected to, and look for **IP address**. Some phones hide it under **Advanced** or **View more**.
- **iPhone:** Settings, Wi-Fi, tap the **i** next to your network, and look for **IP Address**.
- **Windows:** Settings, Network & internet, your network's properties, **IPv4 address**.
- **Mac:** System Settings, Wi-Fi, **Details** next to your network, **IP address**.

### Step 2: switch on Developer mode on the TV

Do [Part 2](#part-2-switch-on-developer-mode-on-the-tv) below. Where it asks for your computer's IP
address, type the number Apps2Samsung shows (Step 1, item 3), not the TV's own address. Restart the TV
as described there.

### Step 3: install BoschTV

1. Open Apps2Samsung and pick your TV. If the TV is not ready (Developer mode off, the wrong IP
   address on the TV, a restart still needed), Apps2Samsung says what is wrong.
2. Choose the downloaded `boschtv-samsung.wgt` and press **Install**. The button for a file of your own is
   easy to miss:
   - **On a phone:** scroll to the very bottom of the **Install** tab and tap **WGT / TPK**. The list above
     it is long; type a few random letters in the search box to empty it. The file is in your phone's
     **Downloads**.
   - **On a computer:** press **Install a file…**, next to the search box.
3. The first time, Apps2Samsung asks you to sign in to Samsung once. It uses that to make the
   certificate for your TV, and reuses it for every later install.
4. Open BoschTV from the TV's Apps panel and log in (Part 6 below).

### Updates, the easy way

BoschTV keeps itself up to date. It downloads a new version while you use it, and the next time you open
BoschTV you have it. Want it right away? Open Settings, **Check for updates**, and then **Restart BoschTV now**.
If a new version does not open properly on your TV, BoschTV goes back to the one before it by itself.

Only now and then a new version has to be installed by hand. BoschTV then says so ("BoschTV x is here" when you
open it). An older BoschTV that does not keep itself up to date yet says the same: install the new one once, and from
then on it does.

To install by hand, download `boschtv-samsung.wgt` again (the link always gives the newest version) and install it with
Apps2Samsung the same way. No new sign-in is needed.

### What can go wrong

- *Apps2Samsung does not find the TV:* the TV must be on, and both must be on the same network (not
  a guest network, and no VPN on the phone). If it still does not show up, open the **⋯** menu and choose
  **Add TV by IP…**.
- *It finds the TV but cannot install:* Developer mode must be on, and the IP address typed on the TV must
  be the one of the device running Apps2Samsung. A phone
  can get a new IP address now and then; type the new one on the TV.
- *BoschTV is gone after switching the TV off:* see "Does the app stay on the TV?" above. Install
  it again with Apps2Samsung; it takes a minute once the certificate exists.

## The command-line way

The rest of this guide is the way with Samsung's own Tizen Studio. Part 2 (Developer mode) and
Part 6 (log in) are the same for the easy way.

## What you need

- A Samsung TV from 2019 or newer, connected to the internet, with the latest firmware (Samsung
  asks for this).
- A computer on the **same home network** as the TV. The build scripts are written for **macOS or
  Linux**. On Windows it may work inside WSL (Windows' built-in Linux).
- On the computer:
  - **Node.js 22** or newer (from https://nodejs.org; it includes `npm`), only if you build the
    package yourself (Part 4, way B). The build was done here with Node.js 26.
  - **Tizen Studio** with Samsung's **TV Extensions** and the **Samsung Certificate Extension**
    (version 2.0.73 or newer; older versions can no longer make certificates since September 2025).
  - **Java 17** (Tizen Studio's command-line tools use it; on a Mac: `brew install openjdk@17`).
- The package: the `boschtv-samsung.wgt` download, or the BoschTV source code to build it yourself
  (Part 4).
- A free **Samsung account** (https://account.samsung.com).
- Your IPTV login.
- Time: 1 to 2 hours the first time.

## Part 1: find your TV's DUID and IP address

1. On the TV, open **Menu → Support → Contact Samsung**. Write down the **Unique Device ID**
   (the DUID).
2. Find the TV's **IP address** (its address on your home network, four numbers with dots, like
   `192.168.1.60`) in the TV's network settings, under network status. Write it down.
3. Find your **computer's** IP address too (on a Mac: System Settings → Wi-Fi → Details, or
   Network). You type it on the TV in Part 2.

## Part 2: switch on Developer mode on the TV

1. On the TV remote, press the **Home** button and open **Apps**, the screen with all the TV's apps.
2. With that screen open, press **1 2 3 4 5** on the remote, one after the other. There is no box to type
   in and you may not see the numbers. If your remote has no number keys, press the button with
   **123** and four coloured dots, near the top: the numbers then appear on the screen. Choose 1 2 3 4 5
   with the arrows and the middle button, then **Done** if the TV shows it. If you see coloured buttons
   instead of numbers, press the 123 button again.
3. A window **Developer mode configuration** opens by itself. If nothing happens, scroll down in Apps,
   open **App Settings**, and press 1 2 3 4 5 there. Newer TVs want it there.
4. Set **Developer mode** to **On**.
5. At **Host PC IP**, enter the IP address of your **computer** (from Part 1, step 3), or of the phone that
   runs Apps2Samsung. There are four boxes: one part of the address in each, so `192.168.1.20` is 192, 168,
   1 and 20. Choose **OK**.
6. Restart the TV when asked. If the TV has **Samsung Instant On**, a restart is not enough: pull the
   power plug, wait a moment and plug it in again.
7. Open **Apps** again. **Develop Mode** (Samsung's spelling) now shows at the top.

What can go wrong:
- *Nothing happens when you type 12345:* try both places, the Apps screen and **App Settings** inside it.
  It does not work in the TV's normal Settings menu, or while you watch a channel.
- *The remote has no number keys and no 123 button, or no numbers appear:* open the **Remote** tab in
  Apps2Samsung. It works as a remote for the TV and has number keys
  (on a phone: **Media**, then **123**). The TV asks once if it may connect.
- *The IP address of your computer changes later* (routers sometimes give a new one): enter the new
  one here, or the computer can no longer reach the TV.

## Part 3: install Tizen Studio and make your certificate

1. Download Tizen Studio from Samsung's "Installing TV SDK" page (link under Sources) and run the
   installer.
2. Open Tizen Studio's **Package Manager**. On the **Extension SDK** tab, install **TV Extensions**
   and **Samsung Certificate Extension**.
3. Open **Tools → Certificate Manager**. If a window **Migration for Certificate Profile** appears,
   choose **Cancel**.
4. Click **+**, choose **Samsung**, then **TV**, then **Next**.
5. Type a profile name, for example `mytv`. Remember it: you need it in Part 4. Choose **Next**.
6. Choose **Create a new author certificate**, fill in the fields, sign in with your Samsung
   account when asked, and choose a backup folder. Keep that backup safe: updates must be signed
   with the same author certificate.
7. Choose **Create a new distributor certificate**. Add your TV's **DUID** (type it, or choose **+**
   next to the TV if Tizen Studio already sees it). Leave the privilege level as offered for a
   normal (public) app.
8. Choose **Finish**.

This part has no command-line alternative: the Samsung sign-in only works in the Certificate Manager
window. Steps 1 to 8 follow Samsung's page; they were not done here with a Samsung account.

## Part 4: get the package and sign it

All of this happens in a terminal (on a Mac: the **Terminal** app). Choose way A or way B. Both end
with a `.wgt` file signed with **your** profile from Part 3 (here `mytv`).

### Way A: download it and sign it

1. Download `boschtv-samsung.wgt` from
   https://github.com/boschtv/boschtv/releases/latest/download/boschtv-samsung.wgt (or from the
   newest release on the project's GitHub page, under Assets). It is not signed. If the link answers
   "Not Found", the newest release was made without this file: use way B, or wait for the next release.
2. Make Tizen Studio's tools findable, and open a terminal in the folder where you saved the file
   (here `Downloads`):

   ```sh
   export PATH="$HOME/tizen-studio/tools:$HOME/tizen-studio/tools/ide/bin:$PATH"
   cd ~/Downloads
   ```

3. Sign the file with your profile:

   ```sh
   tizen package -t wgt -s mytv -- boschtv-samsung.wgt
   ```

   The tool signs the file in place and prints `Package( ... /boschtv-samsung.wgt ) is created
   successfully.` The same file now holds your signature.
4. Go on with Part 5. In it, the folder is the one you saved the file in, and the file name is
   `boschtv-samsung.wgt`.

What can go wrong:
- *`tizen: command not found`:* the `export PATH=...` line was not run in this terminal, or Tizen
  Studio is somewhere else than `~/tizen-studio`.
- *A Java error:* Tizen Studio's tools need Java 17. Set `JAVA_HOME` to the folder of your Java 17.
- *The profile is not found:* use the profile name you typed in Part 3, step 5, exactly.

### Way B: build and sign it yourself

1. Download the BoschTV source code. On the project's GitHub page choose **Code → Download ZIP**
   and unpack it, or use `git clone`. Open a terminal in the unpacked folder.
2. Build the Samsung package and sign it with your profile:

   ```sh
   cd smarttv
   npm ci
   TIZEN_PROFILE=mytv npm run package -- tizen
   ```

   - The project's scripts expect Tizen Studio in `~/tizen-studio` and Java 17 from Homebrew. If yours
     are elsewhere, set `TIZEN_STUDIO=<folder>` and `JAVA_HOME=<folder>` in front of the command.
3. The package is now in `smarttv/dist/`, named like `BoschTV-tizen-2.32.3.wgt` (the numbers are the
   version).

Without `TIZEN_PROFILE=...` the package is signed with the project's local test certificate, and a
real TV refuses it.

What can go wrong:
- *`npm: command not found`:* install Node.js and open a new terminal.
- *"Tizen Studio CLI not found" or a Java error:* check where Tizen Studio and Java 17 are, as above.
- *On a Mac, errors about certificates while downloading:* this happened on the project's own Mac.
  Run `export NODE_EXTRA_CA_CERTS=/etc/ssl/cert.pem` and try again.

## Part 5: send it to the TV

Keep the TV on and in Developer mode. Run these from Tizen Studio's tools. On a Mac, first make them
findable (way A of Part 4 did this already, in its terminal):

```sh
export PATH="$HOME/tizen-studio/tools:$HOME/tizen-studio/tools/ide/bin:$PATH"
```

1. Connect to the TV (use the TV's IP address):

   ```sh
   sdb connect 192.168.1.60
   ```

2. List the connected devices and note the name in the last column (the **target name**):

   ```sh
   sdb devices
   ```

3. Allow installs on that TV (Tizen Studio's Device Manager calls this **Permit to install
   applications**). Replace `<target>` with the target name.

   ```sh
   tizen install-permit -t <target>
   ```

4. Install BoschTV. `-n` is the file name, and the folder after `--` is the folder that file is in.

   Way A (the downloaded file, signed in Part 4, here in `Downloads`):

   ```sh
   tizen install -n boschtv-samsung.wgt -t <target> -- ~/Downloads
   ```

   Way B (from the `smarttv` folder):

   ```sh
   tizen install -n BoschTV-tizen-2.32.3.wgt -t <target> -- dist
   ```

5. Start it, from the computer or from the TV's Apps panel:

   ```sh
   tizen run -p BoschTV001.BoschTV -t <target>
   ```

What can go wrong:
- *`sdb devices` does not list the TV:* check that the IP address entered in Developer mode is your
  computer's current one, that both are on the same network, and restart the TV.
- *Install error about the certificate, or "Error 1010" / "App install fail":* Samsung says signing
  is the usual cause. Make sure the profile in Part 4 is your Samsung profile and that it lists this
  TV's DUID. A file straight from the download, not yet signed, is refused too.
- *"Error 118":* the `.wgt` file was changed after it was built. Download or build it again (and
  sign it again).
- *"Error 205":* Samsung links this to the certificate's privilege level. Make a new certificate
  profile.

## Part 6: log in

1. Open **BoschTV** on the TV.
2. Type the server address, username and password with the remote. On Samsung there is no QR code
   for logging in with your phone: it would need a small server on the TV, and it is not clear that
   Samsung allows that for apps like this.
3. The first time, the app reads your provider's catalog. That takes a minute or two.

What can go wrong:
- *"That didn't work" after the login:* the provider may refuse calls from a TV app. The Samsung app
  then tries a second way, through the TV's own download function. Whether either works on a real
  TV is not known.

## Keep it working

- **Developer mode must stay on.** Samsung no longer allows installing over USB.
- **If the app disappears after switching the TV off,** that is what Samsung's FAQ describes. Do
  Part 5 again (steps 1, 2, 4).
- **When the certificate expires,** make a new one (Part 3, steps 3 to 8; you can reuse your author
  certificate backup), build and sign again (Part 4) and install again (Part 5).
- **A new TV,** or a repaired one with a new DUID, needs a new distributor certificate.

## Update

BoschTV keeps itself up to date; see "Updates, the easy way" above. When it asks you to install a new version
by hand, this is the command-line way:

1. Get the newer file and sign it again (Part 4), with the **same** profile: download
   `boschtv-samsung.wgt` again (way A; the link always gives the newest release) and sign it, or
   download the newer source code and build and sign it (way B).
2. Install it with Part 5. Samsung says the old version is removed by itself when you install the new
   one.

Whether your login and list survive an update is not known. If not, log in again.

## Remove

From the computer, with the TV connected (Part 5, steps 1 and 2):

```sh
tizen uninstall -p BoschTV001.BoschTV -t <target>
```

You can also remove it on the TV from the Apps panel like other apps.
To switch Developer mode off: Apps, App Settings, type 12345, set Developer mode to Off.

## Where your data goes

- Your login, history and list are kept in the app's storage on the TV.
- If you choose to use your profiles and history on your other devices too, they are encrypted on the TV
  first and then kept on BoschTV's own server. Your username and password are not sent there. You can stop
  this, and delete everything on that server, in Settings.
- The app talks to your provider, and to public services for posters and descriptions (TMDB), skip times
  (TheIntroDB, IntroDB), TV guides, sport scores, subtitles (OpenSubtitles), trailers (YouTube) and new
  versions (GitHub).
- Your Samsung account is only used by Samsung's Certificate Manager to make the certificate;
  BoschTV never sees it.

## Store version?

BoschTV is not in Samsung's app store. New Samsung sellers may only publish in the United States;
anything wider needs a partner contract with Samsung. The app would first have to be tried on a
real TV.

## Sources

Read on 2026-12-18:

- Samsung Developers, "TV Device" (Apps, App Settings, 12345, "Developer mode configuration", host
  computer IP, restart, "Develop Mode" in Apps; USB installs no longer supported; old version
  uninstalled when a new one is installed; Error 1010 and signing):
  https://developer.samsung.com/smarttv/develop/getting-started/using-sdk/tv-device.html
- Samsung Developers, "Creating Certificates" (Certificate Manager steps, Samsung → TV, author and
  distributor certificate, DUID under Menu → Support → Contact Samsung → Unique Device ID, same author
  certificate for updates): https://developer.samsung.com/smarttv/develop/getting-started/setting-up-sdk/creating-certificates.html
- Samsung Developers, "Installing TV SDK" (Tizen Studio 6.1, TV Extensions and Samsung Certificate
  Extension, versions before 2.0.73 cannot make certificates after September 2025):
  https://developer.samsung.com/smarttv/develop/getting-started/setting-up-sdk/installing-tv-sdk.html
- Samsung Developers, "Command Line Interface" (`sdb devices`, `tizen install -n ... -t ... -- <folder>`,
  `tizen run -p <application id>`, `tizen uninstall`, "Permit to install applications"):
  https://developer.samsung.com/smarttv/develop/getting-started/using-sdk/command-line-interface.html
- Samsung Developers, "Application Testing Q&A" (apps installed through Tizen Studio are uninstalled
  when the TV is switched off; Instant On power cycle; errors 118 and 205):
  https://developer.samsung.com/smarttv/develop/faq/application-testing.html
- Samsung Developers, "Becoming a Seller Office member" (Public Sellers: United States only; from the
  earlier research, not re-read today):
  https://developer.samsung.com/tv-seller-office/guides/membership/becoming-seller-office-member.html
- Community, not Samsung: Apps2Samsung, README, wiki "Quick start" and release v3.3.1 (Windows, macOS,
  Linux, Android, iPhone; "your own .wgt or .tpk, and press Install"; one Samsung sign-in for the
  certificate, reused; not for Orsay TVs before 2015) (https://github.com/Apps2Samsung/Apps2Samsung), and the
  Samsung Jellyfin Installer FAQ (Tizen TVs from 2015 on, not Orsay; 12345 under App Settings on
  Tizen 10): https://github.com/Jellyfin2Samsung/Samsung-Jellyfin-Installer/wiki/FAQ
- The local help of Tizen CLI 2.5.25 (`tizen install --help`, `tizen install-permit --help`), read on
  this Mac.
