# Install BoschTV on a Samsung TV (Tizen)

> **Not tried on a real Samsung TV yet.** The Samsung app has only run on a laptop: in a desktop
> browser and in Samsung's TV Simulator, where it logs in, shows the screens and plays a film (the
> simulator plays video with a desktop browser, not with a TV's player). Building and signing the
> package with a local test certificate was done on a Mac on 2026-12-18. Everything that happens on
> the TV itself has never been tried.
>
> Steps marked **[Not tried on a real TV yet]** follow Samsung's own developer pages, but nobody on
> this project has done them on a Samsung TV. Steps marked **[Done on a laptop]** were run here.
>
> If you try it, please open an issue on GitHub and say what happened.

BoschTV is a player. It has no channels, films or series. You need your own IPTV subscription
(server address, username and password). Your login, history and list stay on the TV.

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
from 2015 on, and not the older "Orsay" TVs from before 2015. **[Not tried on a real TV yet]**

**Does the app stay on the TV?** Not known. Samsung's own FAQ says: "Applications installed to a TV
through the Tizen Studio are uninstalled when the TV is switched off", and also when the TV is
disconnected from Tizen Studio, and calls this "the intended platform behavior". Community
installers that people use for other apps are built on the idea that the app stays, but no report
could be checked here. If Samsung's FAQ is right for your TV, you would have to install again after
every time the TV is fully switched off. **[Not tried on a real TV yet]**

**Does the certificate expire?** Yes, certificates have an end date, but Samsung's pages do not say
how long a TV certificate lasts. After it expires you make a new one and install again. Whether an
app already on the TV stops working at that moment is not known.

**Are there easier installers?** Yes: Apps2Samsung, below ("The easy way"). It is made by the
community, not by Samsung, and was not tried here. Docker images such as
`nbubash/tizen-wgt-install` do the same from a command line. They all still need Developer mode,
and the same limits apply.

## The easy way: Apps2Samsung

**[Not tried on a real TV yet]** for every step in this section. Apps2Samsung is made by the
community, not by Samsung and not by this project. The screen names below come from its published
pages (version 3.3.1); your version may word them a little differently.

What you need: the TV (2019 or newer for BoschTV), a computer (Windows, macOS or Linux) **or** an
Android phone or iPhone on the same home network, a free Samsung account
(https://account.samsung.com), your IPTV login, and about 30 minutes.

### Step 1: get Apps2Samsung and the BoschTV file

1. Download Apps2Samsung from https://github.com/Apps2Samsung/Apps2Samsung/releases/latest (under
   **Assets**, the file for your computer; for a phone, the project's front page says where to get
   it). Take
   the version marked stable, not the beta.
2. Download `boschtv-samsung.wgt` on the **same** device:
   https://github.com/boschtv/boschtv/releases/latest/download/boschtv-samsung.wgt
3. Find this device's own **IP address** (on a computer: the network settings; on a phone: Settings,
   Wi-Fi, tap your network). You type it on the TV in Step 2.

### Step 2: switch on Developer mode on the TV

Do [Part 2](#part-2-switch-on-developer-mode-on-the-tv) below. Where it asks for your computer's IP
address, type the IP address of the device that runs Apps2Samsung (Step 1, item 3). Restart the TV
as described there.

### Step 3: install BoschTV

1. Open Apps2Samsung and pick your TV. If the TV is not ready (Developer mode off, the wrong IP
   address on the TV, a restart still needed), Apps2Samsung says what is wrong.
2. Choose to install **a file of your own** (not one from its catalog) and pick the downloaded
   `boschtv-samsung.wgt`. Press **Install**.
3. The first time, Apps2Samsung asks you to sign in to Samsung once. It uses that to make the
   certificate for your TV, and reuses it for every later install.
4. Open BoschTV from the TV's Apps panel and log in (Part 6 below).

### Updates, the easy way

BoschTV tells you when there is a new version ("BoschTV x is here" when you open it, and a dot on
Settings). It cannot install it itself: a Samsung TV only takes a package signed for it by you.
**[Not tried on a real TV yet]**

To install it, download `boschtv-samsung.wgt` again (the link always gives the newest version) and install it with
Apps2Samsung the same way. No new sign-in is needed.

### What can go wrong

- *Apps2Samsung does not find the TV:* both must be on the same network, Developer mode must be on,
  and the IP address typed on the TV must be the one of the device running Apps2Samsung. A phone
  can get a new IP address now and then; type the new one on the TV.
- *BoschTV is gone after switching the TV off:* see "Does the app stay on the TV?" above. Install
  it again with Apps2Samsung; it takes a minute once the certificate exists.

## The command-line way

The rest of this guide is the way with Samsung's own Tizen Studio. Part 2 (Developer mode) and
Part 6 (log in) are the same for the easy way.

## What you need

- A Samsung TV from 2019 or newer, connected to the internet, with the latest firmware (Samsung
  asks for this). **[Not tried on a real TV yet]**
- A computer on the **same home network** as the TV. The build scripts are written for **macOS or
  Linux**. Windows was not tried; it may work inside WSL (Windows' built-in Linux).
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
   (the DUID). **[Not tried on a real TV yet]**
2. Find the TV's **IP address** (its address on your home network, four numbers with dots, like
   `192.168.1.60`) in the TV's network settings, under network status. Write it down.
   **[Not tried on a real TV yet]**
3. Find your **computer's** IP address too (on a Mac: System Settings → Wi-Fi → Details, or
   Network). You type it on the TV in Part 2.

## Part 2: switch on Developer mode on the TV

1. On the TV, open **Smart Hub** (the Home button) and go to **Apps**. **[Not tried on a real TV yet]**
2. Scroll down to **App Settings** and open it. **[Not tried on a real TV yet]**
3. Type **12345** with the remote (or the on-screen number pad). A window **Developer mode
   configuration** opens. **[Not tried on a real TV yet]**
4. Set **Developer mode** to **On**. **[Not tried on a real TV yet]**
5. Enter your **computer's** IP address (from Part 1, step 3) and choose **OK**.
   **[Not tried on a real TV yet]**
6. Restart the TV when asked. If the TV has **Samsung Instant On**, a restart is not enough: pull the
   power plug, wait a moment and plug it in again. **[Not tried on a real TV yet]**
7. Open **Apps** again. **Develop Mode** (Samsung's spelling) now shows at the top.
   **[Not tried on a real TV yet]**

What can go wrong:
- *Nothing happens when you type 12345:* make sure you are in the Apps panel or App Settings, and
  type it again. On some years the place differs. **[Not tried on a real TV yet]**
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
   successfully.` The same file now holds your signature. (This command was checked here with a local
   test certificate, not with a Samsung one. **[Not tried on a real TV yet]**)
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
   - Building and signing worked here, but with a local test certificate, not with a Samsung
     certificate. **[Done on a laptop]** (with a test certificate only)
3. The package is now in `smarttv/dist/`, named like `BoschTV-tizen-2.32.3.wgt` (the numbers are the
   version). **[Done on a laptop]**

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

1. Connect to the TV (use the TV's IP address): **[Not tried on a real TV yet]**

   ```sh
   sdb connect 192.168.1.60
   ```

2. List the connected devices and note the name in the last column (the **target name**):
   **[Not tried on a real TV yet]**

   ```sh
   sdb devices
   ```

3. Allow installs on that TV (Tizen Studio's Device Manager calls this **Permit to install
   applications**). Replace `<target>` with the target name. **[Not tried on a real TV yet]**

   ```sh
   tizen install-permit -t <target>
   ```

4. Install BoschTV. `-n` is the file name, and the folder after `--` is the folder that file is in.
   **[Not tried on a real TV yet]**

   Way A (the downloaded file, signed in Part 4, here in `Downloads`):

   ```sh
   tizen install -n boschtv-samsung.wgt -t <target> -- ~/Downloads
   ```

   Way B (from the `smarttv` folder):

   ```sh
   tizen install -n BoschTV-tizen-2.32.3.wgt -t <target> -- dist
   ```

5. Start it, from the computer or from the TV's Apps panel: **[Not tried on a real TV yet]**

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

1. Open **BoschTV** on the TV. **[Not tried on a real TV yet]**
2. Type the server address, username and password with the remote. On Samsung there is no QR code
   for logging in with your phone: it would need a small server on the TV, and it is not clear that
   Samsung allows that for apps like this.
3. The first time, the app reads your provider's catalog. That takes a minute or two.

What can go wrong:
- *"That didn't work" after the login:* the provider may refuse calls from a TV app. The Samsung app
  then tries a second way, through the TV's own download function. Whether either works on a real
  TV is not known. **[Not tried on a real TV yet]**

## Keep it working

- **Developer mode must stay on.** Samsung no longer allows installing over USB.
- **If the app disappears after switching the TV off,** that is what Samsung's FAQ describes. Do
  Part 5 again (steps 1, 2, 4). **[Not tried on a real TV yet]**
- **When the certificate expires,** make a new one (Part 3, steps 3 to 8; you can reuse your author
  certificate backup), build and sign again (Part 4) and install again (Part 5).
- **A new TV,** or a repaired one with a new DUID, needs a new distributor certificate.

## Update

There is no automatic update on Samsung. The easy way: see "Updates, the easy way" above. The
command-line way:

1. Get the newer file and sign it again (Part 4), with the **same** profile: download
   `boschtv-samsung.wgt` again (way A; the link always gives the newest release) and sign it, or
   download the newer source code and build and sign it (way B).
2. Install it with Part 5. Samsung says the old version is removed by itself when you install the new
   one.

Whether your login and list survive an update is not known. If not, log in again.
**[Not tried on a real TV yet]**

## Remove

From the computer, with the TV connected (Part 5, steps 1 and 2): **[Not tried on a real TV yet]**

```sh
tizen uninstall -p BoschTV001.BoschTV -t <target>
```

You can also remove it on the TV from the Apps panel like other apps. **[Not tried on a real TV yet]**
To switch Developer mode off: Apps, App Settings, type 12345, set Developer mode to Off.

## Where your data goes

- Your login, history and list are kept in the app's storage on the TV only.
- The app talks to your provider, to TMDB (posters, descriptions), to TheIntroDB and IntroDB (skip
  times). Nothing goes to this project.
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
