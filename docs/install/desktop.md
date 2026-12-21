# Install BoschTV on a computer (Mac, Windows, Linux)

> **What was tried:** the desktop app is new. Its packages were made and started on a laptop:
> - **Mac, M chip:** started from the package. It showed Home and played a test film with Dolby sound.
> - **Mac, Intel:** started the same way, on an M-chip Mac through Rosetta (Apple's translator for
>   Intel apps). The same checks passed.
> - **Linux:** started in a clean Ubuntu 24.04 (in a container, with a virtual screen) as far as the
>   login screen. The `.deb` was not installed there, and it never ran on a real Linux computer.
> - **Windows:** the installer was made, but it has **not** run on a Windows computer yet.
>
> The warnings each system shows the first time (below) were not seen on a real download yet either.
> If you try it, please open an issue on GitHub and say what worked.

It is the same app as on the TVs, in a window. BoschTV is a player. It has no channels, films or series.
You need your own IPTV subscription (server address, username and password). Your login, history and list
stay on the computer.

## What you need

- A Mac (macOS 12 or newer), a Windows 10 or 11 PC, or a 64-bit Linux PC.
- Your IPTV login: server address, username, password.
- No account. Time: about 5 minutes.

## Which file?

Download it from the newest release. The links always give the newest version:

| Computer | File |
| --- | --- |
| Mac with an M chip (M1 and later; Apple menu → About This Mac says "Chip Apple M…") | [boschtv-mac-apple-silicon.dmg](https://github.com/boschtv/boschtv/releases/latest/download/boschtv-mac-apple-silicon.dmg) |
| Mac with an Intel processor ("Processor … Intel …") | [boschtv-mac-intel.dmg](https://github.com/boschtv/boschtv/releases/latest/download/boschtv-mac-intel.dmg) |
| Windows 10 or 11 | [boschtv-windows.exe](https://github.com/boschtv/boschtv/releases/latest/download/boschtv-windows.exe) |
| Debian, Ubuntu, Linux Mint | [boschtv-linux.deb](https://github.com/boschtv/boschtv/releases/latest/download/boschtv-linux.deb) |
| Any other Linux | [boschtv-linux.AppImage](https://github.com/boschtv/boschtv/releases/latest/download/boschtv-linux.AppImage) |

If a link answers "Not Found", the newest release was made before the desktop app was added. Wait for the
next one.

## Mac

1. Open the `.dmg` file you downloaded. Drag **BoschTV** onto **Applications**.
2. Open **BoschTV** from Applications. The first time, macOS says it could not check the app, because the app
   is not registered with Apple (that costs money every year). Choose **Done**.
3. Open **System Settings → Privacy & Security**. Scroll down to **Security**: it says that "BoschTV" was
   blocked. Choose **Open Anyway**, then **Open Anyway** again, and confirm with your password or Touch ID.
   - From then on BoschTV opens like any app.
   - macOS says the app "is damaged and can't be opened"? Then open **Terminal** and type:
     `xattr -dr com.apple.quarantine /Applications/BoschTV.app`, then open the app again.
4. Log in with your IPTV subscription.

## Windows

1. Open `boschtv-windows.exe`. Windows may say **"Windows protected your PC"**, because the app is not signed
   with a paid certificate. Choose **More info**, then **Run anyway**.
2. It installs for your own Windows user. It does not ask for an administrator. A shortcut appears on the
   desktop and in the Start menu, and BoschTV opens.
3. Log in with your IPTV subscription.

## Linux

**Debian, Ubuntu, Linux Mint:** in a terminal, in the folder with the download:

```sh
sudo apt install ./boschtv-linux.deb
```

Then open **BoschTV** from the app menu.

**Any other Linux (AppImage):** make the file runnable and start it:

```sh
chmod +x boschtv-linux.AppImage
./boschtv-linux.AppImage
```

- Nothing happens, or it asks for FUSE: install FUSE 2 (Ubuntu 24.04: `sudo apt install libfuse2t64`,
  older versions: `sudo apt install libfuse2`).
- On Ubuntu 24.04 and newer an AppImage may stop at once with a message about the "sandbox". Use the `.deb`
  then: it installs the rule the app needs.

## Using it

The mouse works as you would expect, and the keyboard works like the TV remote:

| | Mouse | Keyboard |
| --- | --- | --- |
| Select and open, OK | click | arrow keys, Enter |
| Next or previous row | scroll wheel or swipe: one row each time | up and down arrows |
| Along a row, one tile at a time | the arrow at the end of the row | left and right arrows |
| Menu of a film or series (My List and more) | right click | hold Enter |
| Back | the back button on the side of the mouse | Esc or Backspace |
| Show the controls of a film or channel | move the mouse | any arrow key |
| Play, pause | click on the picture | Space |
| Next or previous channel | | Page Up, Page Down |
| Full screen | double click on a playing film, or View → Toggle Full Screen | Ctrl+Cmd+F (Mac), F11 (Windows, Linux) |
| Next field when logging in | | Tab (Shift+Tab goes back) |

Films and channels with Dolby or DTS sound play too: the app turns that sound into stereo for the computer's
speakers or headphones. For that it carries ffmpeg (a free program for video and sound, under the GPL). Its
licence is inside the app, as `ffmpeg.LICENSE`.

## Update

The app does not update itself yet. To get a new version, download the file again and install it the same
way, over the old one. Your login, profiles, history and list stay.

## Remove

- **Mac:** drag BoschTV from Applications to the Bin. What it kept is in
  `~/Library/Application Support/BoschTV`. Delete that folder too to remove your login and history.
- **Windows:** Settings → Apps → BoschTV → Uninstall. What it kept is in `%APPDATA%\BoschTV`.
- **Linux:** `sudo apt remove boschtv-desktop`, or delete the AppImage file. What it kept is in `~/.config/BoschTV`.
