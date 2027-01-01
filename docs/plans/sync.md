# Plan: the same profiles and Continue watching on every device

"TV" below also means a phone (`smarttv/src/phone/`) and a computer (`smarttv/platforms/desktop/`): they are devices like
any other, with the same question at login, and can let each other in.

Status: steps 1 (server and format, in `sync/`) and 2 (groundwork in both apps) are built. The server is
online since 28 December 2026, with its ten databases. Steps 3 and 5 work in every app (Google TV,
smart TV, phone and desktop). Step 4 is still to do.

## Goal

- Stop on one TV, go on on another, with the same profiles.
- No BoschTV account: the provider login recognises the household.
- More than one provider can belong to one household. A new provider asks to be linked.
- Free to run for years. Expected size: fewer than 800 households.

## What the viewer sees

| Situation | What happens |
| --- | --- |
| Login on the first TV | One question: "Use your profiles and history on your other TVs too?" Yes makes a household; "Not now" keeps everything on this TV. It can be changed in Settings |
| Login on a second TV, same provider | "This subscription is already used on another TV. Continue with those profiles?" After yes it is in: the login is enough |
| Adding provider B on a TV that syncs | "Link this subscription to your profiles and history?" After yes, B is recognised on other TVs as well |
| New TV with only provider B, not linked | "Already using BoschTV on another TV?" Yes asks for the recovery code; no starts fresh |
| Both TVs already have profiles | Choose per profile: join it with one from the household, or keep it as a separate profile |
| Subscription shared with another family | "Start separately" at the question. That household links its TVs with a code, not by login |

Settings gets a subject "Your TVs": the linked TVs and subscriptions, remove a TV, show the
recovery code, stop syncing, and delete everything on the server.

### Watching on another device

Nothing is asked as long as the provider gives every device its stream. Only when it refuses one, or cuts one off, while
another device of the household watches:

| Where | What happens |
| --- | --- |
| The device that wants to watch | "Living room TV is watching. Watch here instead?" Yes or Not now |
| The other device, after Yes | It stops, and shows "Now watching on iPhone" with a button to take it back |
| The device that asked | Goes on at the exact place the other one was |
| A silent picture (Live TV page, preview on Home) | Makes way without a question |

Only devices that are linked and have the app open take part. It is a message in the app, not a push notification.

## What is synced

- Profiles (name, avatar, colour, kids, place in the list).
- Per profile: progress and history, titles hidden from Continue watching, My List, thumbs, favourite channels.
- Per profile: what was watched, when and for how many minutes, for the stats page. One item a month, measured at about 450 bytes for a normal month and under 2 KB for a very busy one.
- Not synced: provider logins, languages, playback settings, channel settings, reminders, the recently watched channels.

## Parts

- **Server:** one Cloudflare Worker with a D1 database, in a new `sync/` folder. Its address is a build
  setting; a build without it does not show the feature. Anyone can run it on their own Cloudflare account.
- **Apps:** a sync client in the Android app and in the smart TV app, with the same format. Shared test
  vectors go in `contracts/`, as for the catalog rules.

**The TV always saves locally first.** Sync runs behind it, so a server that is down, full or gone never
costs anyone their place, and every TV can fill a new server from its own copy.

## Recognition and privacy

- A household has a random id and a random 256-bit key. The key is made on the TV and never sent readable.
- From the login (server address, username and password) the TV derives, with a slow hash, a lookup code and a key.
  Only the code goes to the server. The household key is kept there locked with the other one, so **whoever has the
  login gets in**, the provider in theory too. That is a choice (December 2026): people only log in on their own
  devices, and one that does not belong can be removed. Before 2.44 a TV that was already in had to approve it.
- The recovery code opens the household key without a login.
- Each TV has its own random access token (the server keeps only its hash), so one TV can be removed.
- Titles, profiles and progress are encrypted on the TV. The server sees ids, sizes and times.
- Every call carries an app key that is built into our apps (from Infisical), so whoever only finds the address
  gets nothing. It can be dug out of an app, so nothing else depends on it.
- Lookups and coming in are rate limited.

A removed TV cannot fetch anything new, but it still has what it already had. Replacing the household key is
not in the first version.

## Data on the server

| Table | Holds |
| --- | --- |
| `households` | id, revision counter, last used |
| `logins` | lookup code, household |
| `devices` | id, household, token hash, encrypted name, last used |
| `items` | household, item id, revision, encrypted block |
| `joins` | short-lived requests of new TVs, only of apps of before 2.44 |

- One item per profile and title. A series is **one** item with all its episodes packed inside. No pictures or
  episode names: the TV has those in its own catalog. The item id is a keyed hash, so it does not give the title away.
- A TV asks for "everything after revision N". It saves with the revision it last saw; if another TV was first,
  it gets that version back, merges, and saves again.
- Every block starts with a format number. A newer format is left alone by an older app, never overwritten.

### More than one database

The free plan allows 500 MB per database, 10 databases and 5 GB in total. The Worker picks the right one:

- Database 1 is also the directory: it holds `logins` and `joins`, which are small. The other tables are in
  every database.
- A new household gets a database number, which never changes. It is stored with its logins and is part of
  each TV's access token, so a normal save goes straight to the right database without a look-up first.
- All ten are there from the start (`npm run online` in `sync/` makes them). A new household goes to the emptiest
  one, by itself. Nobody has to be moved, and the apps notice nothing.

This adds storage only. The daily limits count for the whole Cloudflare account, not per database.

## Merging

- Per episode or film, the newest place wins, and apart from that the newest checkmark: an episode that was finished on
  the TV stays finished when a part of it is watched on the phone, until somebody takes the checkmark off.
- The newest update also wins for My List, thumbs, hidden titles, favourites and profiles.
- Removing something has to be saved as "removed at", otherwise another TV brings it back. A removal
  still deletes the row; the `removed` table keeps what it was and when.
- "Clear watch history" is saved as a moment too: everything older is gone on all TVs.
- TV clocks can be wrong, so times are corrected with the server's time.

## Changes needed in the apps

1, 2 and 4 are built (`UserDatabase` versions 5 and 6 on Android, version 2 of the smart TV's). 3 and 5 came with step 3.

1. **A profile id that is the same on every TV.** Profiles are numbered per TV; `syncId` is an extra random id.
2. **"Removed at" times**, as above.
3. **Matching titles between providers.** A title's key holds the TMDB number when the provider gives one
   (`m:t123`) and otherwise the name and year (`m:n:name:2025`). The same film can therefore have two keys. Items
   carry kind, name, year and TMDB number, and a TV tries both. If nothing matches, the item is kept, not dropped.
4. **Three times per film or episode.** `updatedAt` is not always when something changed: "mark as seen" keeps an old
   time on purpose, and "mark as not seen" keeps the time as it was. `changedAt` is the real moment.
   An episode the app only put ready as the next one has `changedAt` 1: whatever another TV knows of it wins. `markedAt` is when it was finished, or when the checkmark
   was taken off (0: neither); an item leaves it out when it says nothing new, so apps from before it can read all items.
5. **A changed password or server address.** A TV that already syncs links the new login by itself when it is
   the same subscription with a new password; a new address asks the link question.

## When it syncs

- Fetch: when the app opens, when a profile is chosen, and when coming back from standby. The phone also when Home comes
  on screen (not when it fetched in the last 30 seconds), once a minute while it stays there, and every 5 minutes after
  the first five.
- Save: on pause, on stop, when an episode ends, and every 15 minutes while playing. Pausing again and again is saved
  once a minute. Changes to lists are bundled.
- When the server refuses or cannot be reached: wait longer each time, and keep the changes for later.

## Free limits

For 800 households, about 3 hours a day, about 16 saves a day each. Measured with made-up households
(`npm run measure` in `sync/`): 3 rows per save, and about 104 kB for a year of 1,500 films and episodes.

| | Needed | Free plan |
| --- | --- | --- |
| Requests a day | about 13,000 saves, plus fetching | 100,000 |
| Phone looking at Home | 1 request a minute, about 16,000 for 20 minutes a day in each of 800 households | the same 100,000 requests |
| Rows written a day | about 40,000 (item, its index and the counter) | 100,000 |
| Connections for "Watch here instead" | 2 requests each time a device starts to play | the same 100,000 requests |
| Storage | about 80 MB a year | 500 MB per database, 5 GB in total |

One database would last about six years; there are ten (see "More than one database"). Households that have not synced for 12 months are deleted from the
server; their TVs keep their own copy and can upload it again.

## Steps

1. **Server and format (built).** Worker, D1 tables, tests, format vectors, and a check of the sizes above.
2. **Groundwork in both apps (built).** Shared profile ids, "removed at", the moment of a change. Nothing visible changes.
3. **Same provider on two TVs (built).** Matching titles between providers, the question at login, recovery code, sync, "Your devices", on TV, phone and computer. First release.
   Tried on 28 December 2026 with the Google TV app and the phone app against the online server.
4. **Linking a second provider**, and a new TV that only has that provider.
5. **Joining profiles (built)** of two devices that both already had history. A device that was logged in before asks once,
   in a window over Home, whether to share; a device that is on shows a window when another one wants to join. After that
   the new device asks for each of its used profiles who it is: the same person as one in the household (My List and history
   are put together, of a film or episode both have seen the finished one or else the furthest place counts, and the household's name and settings stay) or someone else (a profile of its
   own). Until that is answered nothing of that profile is shared; "Not now" keeps the question in Settings, Your devices.
   Two profiles that both are in the household already cannot be put together afterwards.

## Still to find out

- The speed on a real 2018 TV: recognising a login takes about 0.1 second on a computer. The encryption itself needs
  nothing those browsers lack.
- Whether the LG, Samsung and VIDAA apps can call the server directly. It allows calls from any page.
- What the privacy text must say, and who answers requests to delete data.
