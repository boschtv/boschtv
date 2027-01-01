# Install BoschTV on your TV or computer

BoschTV is a player. It has no channels, films or series of its own. You log in with your own IPTV
subscription (server address, username and password, the "Xtream Codes" login most providers give
out). This project does not sell, recommend or link to any provider.

Your login stays on the TV or computer. So do your history and your list, unless you choose to use them on
your other devices too: then they are encrypted first and kept on BoschTV's own server.

Rather read this as a web page? https://boschtv.github.io/boschtv/#install

## Which guide do I need?

Find your TV brand, then open the guide for its system.

| Your TV | System | Guide |
| --- | --- | --- |
| Chromecast with Google TV, Google TV streamer, Sony, Philips, TCL and other TVs with Google TV or Android TV | Google TV / Android TV | [google-tv.md](google-tv.md) |
| LG | webOS | [lg.md](lg.md) |
| Samsung | Tizen | [samsung.md](samsung.md) |
| Hisense, and some Toshiba and Sharp TVs | VIDAA | [vidaa.md](vidaa.md) |
| A Mac, Windows PC or Linux PC | Desktop | [desktop.md](desktop.md) |

Not sure? Look at the home screen. Google TV says "Google TV" or shows Google's apps row. LG
has a row of app tiles at the bottom with "LG" in the settings. Samsung's home screen is called
"Smart Hub". VIDAA TVs show "VIDAA" in the settings or the start screen.

## At a glance

| System | What you need | How long the first time | How often you must do it again |
| --- | --- | --- | --- |
| Google TV | The TV and its remote. No computer. | About 10 minutes | Never. Updates come through the app. |
| LG webOS | A free LG developer account, the TV, and a computer once (Windows, Mac or Linux). The easy way needs no commands: webOS Dev Manager puts Homebrew Channel on the TV, and BoschTV installs and updates from there with the remote. | About 30 minutes (easy way), about 1 hour (command line) | The Developer Mode session must be extended before it runs out (LG staff say it can last up to 1000 hours, about 6 weeks). If it runs out, the app is removed and you install again. Updates: on the TV with Homebrew Channel, or with the computer. |
| Samsung Tizen | A free Samsung account, the TV, and a computer **or** a phone running Apps2Samsung (clicks, no commands; it makes the certificate and signs `boschtv-samsung.wgt`). The command-line way needs Tizen Studio on a computer. | About 30 minutes (Apps2Samsung), 1 to 2 hours (Tizen Studio) | Not known. Samsung's own FAQ says apps installed this way are removed when the TV is switched off. The certificate also expires (Samsung does not say when). Every update is installed again with Apps2Samsung. |
| VIDAA (on hold) | A web host you control, the TV, and the `boschtv-vidaa.zip` download (or the source code to build it) | Not known | Not known |
| Desktop (Mac, Windows, Linux) | The computer. No account. | About 5 minutes | Never. A new version is installed over the old one, by hand for now. |

## Please read this first

- **Every release carries a ready-made file for each TV.** Besides `boschtv.apk` (Google TV) it
  holds `boschtv-lg.ipk` (LG), `boschtv-samsung.wgt` (Samsung, **not signed**: you sign it for your
  own TV) and `boschtv-vidaa.zip` (VIDAA: files for a web host). The names never change, so these
  links always give the newest one:
  - https://github.com/boschtv/boschtv/releases/latest/download/boschtv-lg.ipk
  - https://github.com/boschtv/boschtv/releases/latest/download/boschtv-samsung.wgt
  - https://github.com/boschtv/boschtv/releases/latest/download/boschtv-vidaa.zip

  If a link answers "Not Found", the newest release was made before these files were added. Then
  either build the package yourself (each guide shows how) or wait for the next release.
- Something does not work on your TV or computer? Please open an issue on GitHub and say what happened.
