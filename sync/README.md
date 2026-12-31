# The sync server, and the format of what it keeps

The same profiles and Continue watching on every TV, phone and computer of a household, recognised by the provider login. The plan is
in [docs/plans/sync.md](../docs/plans/sync.md). Every app uses it: the smart TV, phone and desktop apps
(`smarttv/src/data/household/`) and the Google TV app (`data/household/` in `app/`). A build without `SYNC_URL` has none of it.

- `src/`: the server, a Cloudflare Worker with a D1 database.
- `format/`: the data format in TypeScript: keys, codes, items, and how two versions of an item become one. It
  runs in the TV browsers of 2018 (no BigInt, no `crypto.subtle` needed).
- `migrations/`: the database tables.
- `../contracts/sync/format.json`: examples every app must reproduce. `npm run vectors` writes them.

```bash
npm ci
npm test            # the real Workers engine and real D1 databases, on your own computer
npm run typecheck
npm run dev         # the server on http://localhost:8787
npm run measure     # what a year of a household costs in storage and writes
```

## What the server knows

It can see: how many households, TVs and items there are, their sizes, when they were saved, and which login code
belongs to which household. While something plays it knows which device of a household is playing, not what; that
is never written to a database. Cloudflare sees internet addresses, as with any website; the server does not store them.

It cannot see: titles, profiles, names of TVs and subscriptions, or the provider login. Those are locked on the TV
with AES-256-GCM and a household key the server never gets. That does not depend on this code being secret.

| Somebody has | They can |
| --- | --- |
| The whole database | Read nothing, except of a household whose provider login they know or guess; a slow hash (PBKDF2, 100,000 rounds) makes guessing expensive |
| A provider login (the provider too) | Get in, as a new device: nobody has to say yes. It shows up in "Your devices", and can be removed there |
| The recovery code | Get in. That is what it is for: 120 random bits, so it cannot be guessed |
| A TV that was removed | Nothing new, but it still has what it had |
| Only the address | Nothing: every call needs the app key |
| The app key (it can be dug out of an app) | Make empty households, up to the limit of the day. No way into a household |

The slow hash of a login gives two halves. One is the code the household is found by; from the other comes a key that
is never sent, and that locks the household key kept with the login. An app of before 2.44 linked its login without
that: then `enter` says `not_open`, until one of the household's devices has the new app and links it again. Until
then the old way is still there for old apps: `join`, and a device that is in answers with `approve`.

## Calls

`POST /v1/<call>` with JSON, sent as `text/plain` (another content type or an `Authorization` header makes a
browser send an extra request first). Bytes are base64url without padding. Every answer has `now`, the server's time;
an error has `error`. `secret` is 32 random bytes the TV makes once and keeps. Every call also sends `app`, the app key;
without a right one the answer is 403 `app_unknown`, before any database is touched.

| Call | Sends | Gets |
| --- | --- | --- |
| `lookup` | `login` | `known` |
| `create` | `secret`, `name`?, `login`?, `label`?, `wrapped`? | `device` |
| `enter` | `login`, `secret` | `device`, `wrapped` |
| `join` (old apps) | `secret`, `publicKey`, `code`, `name`, `login`? | `join`, `expires` |
| `joinState` | `join`, `secret` | `state`: waiting, approved (with `device`, `publicKey`, `wrapped`), refused, expired |
| `cancelJoin` | `join`, `secret` | |
| `recover` | `recovery`, `secret` | `device`, `wrapped` |
| `guide` | `code` ("NL1"), `since`? (ms) | the free TV guide of that country (`src/guide.ts`): the file itself, or 304 when it is no newer |

The rest also sends `device` and `secret`:

| Call | Sends | Gets |
| --- | --- | --- |
| `pull` | `after` ("" at first, then the last `next`) | `items` (`id`, `rev`, `data`), `next`, `more` |
| `push` | `items` (`id`, `base`, `data`), at most 100 | `rev`, `saved` (ids), `conflicts` (`id`, `rev`, `data`) |
| `joins` | `code`? | `joins` waiting for this household, and the one showing that code |
| `approve` | `join`, `publicKey`, `wrapped`, `name`? | |
| `refuse` | `join` | |
| `setRecovery` | `recovery`, `wrapped` | |
| `household` | | `devices`, `logins`, `recovery` (is there a code) |
| `rename` | `name` | |
| `removeDevice` | `id` (its own: stop syncing; the last TV erases the household) | |
| `link` | `login`, `label`?, `wrapped`? | |
| `unlink` | `login` | |
| `erase` | | everything of the household is gone |
| `live` | | `ticket`, for `GET /v1/live/<ticket>` within 30 seconds |

`base` is the revision the TV last saw of the item, 0 for a new one. An item in `conflicts` was not saved: merge
it with the `data` there, and save again with that `rev`. `data: null` with `rev: 0` means the server does not have it.

`GET /v1/live/<ticket>` opens a WebSocket to the room of the household (`src/room.ts`, a Durable Object), where devices
that play something find each other: "Watch here instead?" on a subscription with one stream. The room passes messages
on, locked with the household key, and keeps none. Without it everything plays as before.

Errors: `bad_request`, `unknown_call`, `post_only`, `too_big`, `unknown_device` (removed, or never there: ask to join
again, keep the local copy), `login_taken`, `login_unknown`, `not_open`, `join_unknown`, `recovery_unknown`, `too_many`,
`household_full`, `guide_unknown`, `slow_down` and `busy` (try later).

## Your own server

It fits a free Cloudflare account. The free limits count per account, so give it an account of its own.

```bash
npm ci
export CLOUDFLARE_ACCOUNT_ID=…     # the account's number, in the address of its dashboard
export CLOUDFLARE_API_TOKEN=…      # a token for that account only, with D1: Edit and Workers Scripts: Edit
export SYNC_APP_KEY=…              # openssl rand -base64 32 | tr '+/' '-_' | tr -d '='
npm run online
```

`npm run online` can be run again at any time and from any computer. It finds the databases `boschtv-sync-1` to
`boschtv-sync-10` by their name and makes the ones that are missing, brings their tables up to date, and puts the
server online. It writes `wrangler.local.jsonc` (never committed). The first time, it takes a few minutes before the
address accepts secure connections.

The builds need the same `SYNC_APP_KEY`, and the server's address. To change the key, set `new,old` here and only the
new one in the builds; drop the old one when no app uses it any more.

The owner's values are in Infisical, so there it is:

```bash
infisical run --env prod --path /cloudflare -- npm run online
```

**Ten databases** is all the free plan has: 500 MB each, 5 GB together. A new household goes to the emptiest one and
never moves. Never take a database away or change its number: a TV's id holds it.
