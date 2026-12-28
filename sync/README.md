# The sync server, and the format of what it keeps

The same profiles and Continue watching on every TV of a household, recognised by the provider login. The plan is
in [docs/plans/sync.md](../docs/plans/sync.md). **No app uses this yet.**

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
belongs to which household. While a new TV waits to be let in (at most ten minutes, removed that night) it also has
that TV's name, such as "LG TV". Cloudflare sees internet addresses, as with any website; the server does not store them.

It cannot see: titles, profiles, names of TVs and subscriptions, or the provider login. Those are locked on the TV
with AES-256-GCM and a household key the server never gets. That does not depend on this code being secret.

| Somebody has | They can |
| --- | --- |
| The whole database | Read nothing. Someone who already knows a provider login can check whether it is in there |
| A provider login (the provider too) | See that it is known, and ask to be let in. A TV of the household has to say yes |
| The recovery code | Get in. That is what it is for: 120 random bits, so it cannot be guessed |
| A TV that was removed | Nothing new, but it still has what it had |

The code on both screens is made from the new TV's public key, so a server that swaps the key shows another code.
**The app must compute the code itself from `publicKey`** and never show the one the server sends.

## Calls

`POST /v1/<call>` with JSON, sent as `text/plain` (another content type or an `Authorization` header makes a
browser send an extra request first). Bytes are base64url without padding. Every answer has `now`, the server's time;
an error has `error`. `secret` is 32 random bytes the TV makes once and keeps.

| Call | Sends | Gets |
| --- | --- | --- |
| `lookup` | `login` | `known` |
| `create` | `secret`, `name`?, `login`?, `label`? | `device` |
| `join` | `secret`, `publicKey`, `code`, `name`, `login`? | `join`, `expires` |
| `joinState` | `join`, `secret` | `state`: waiting, approved (with `device`, `publicKey`, `wrapped`), refused, expired |
| `recover` | `recovery`, `secret` | `device`, `wrapped` |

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
| `link`, `unlink` | `login`, `label`? | |
| `erase` | | everything of the household is gone |

`base` is the revision the TV last saw of the item, 0 for a new one. An item in `conflicts` was not saved: merge
it with the `data` there, and save again with that `rev`. `data: null` with `rev: 0` means the server does not have it.

Errors: `bad_request`, `unknown_call`, `post_only`, `too_big`, `unknown_device` (removed, or never there: ask to join
again, keep the local copy), `login_taken`, `login_unknown`, `join_unknown`, `recovery_unknown`, `too_many`,
`household_full`, `slow_down` and `busy` (try later).

## Your own server

It fits a free Cloudflare account. The free limits count per account, so give it an account of its own.

1. `npm ci`, then `npx wrangler login`.
2. `cp wrangler.jsonc wrangler.local.jsonc` (never committed).
3. `npx wrangler d1 create boschtv-sync-1 --location weur`, and put the id it prints in `wrangler.local.jsonc`.
4. `npx wrangler d1 migrations apply DB1 --remote -c wrangler.local.jsonc`
5. `npx wrangler deploy -c wrangler.local.jsonc`

**A next database**, at about 400 MB: make `boschtv-sync-2`, add it to `d1_databases` as `DB2`, apply the migrations to
it, deploy. New households go there. Never take a database away or change its number: a TV's id holds it.
