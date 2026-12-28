-- Every database (DB1, DB2, …) gets all tables. The directory (logins, recoveries, joins) is only used in DB1.
-- Times are milliseconds. Whatever a TV made is a BLOB the server cannot read.

CREATE TABLE households (
  id INTEGER PRIMARY KEY AUTOINCREMENT,   -- never used again, also not after deleting
  rev INTEGER NOT NULL DEFAULT 0,         -- goes up with every save; items carry the value they were saved at
  bytes INTEGER NOT NULL DEFAULT 0,       -- of all items together, for the limit per household
  saving TEXT,                            -- the save that last got through the limit (see push)
  created INTEGER NOT NULL,
  used INTEGER NOT NULL                   -- to the day
);
CREATE INDEX households_used ON households (used);

CREATE TABLE devices (
  id TEXT PRIMARY KEY,
  household INTEGER NOT NULL,
  secret TEXT NOT NULL,                   -- SHA-256 of the TV's own secret
  name BLOB,
  created INTEGER NOT NULL,
  used INTEGER NOT NULL
) WITHOUT ROWID;
CREATE INDEX devices_household ON devices (household);

CREATE TABLE items (
  household INTEGER NOT NULL,
  id BLOB NOT NULL,
  rev INTEGER NOT NULL,
  data BLOB NOT NULL,
  PRIMARY KEY (household, id)
) WITHOUT ROWID;
CREATE INDEX items_rev ON items (household, rev);

CREATE TABLE logins (
  code TEXT PRIMARY KEY,                  -- made from the provider login on the TV
  shard INTEGER NOT NULL,
  household INTEGER NOT NULL,
  label BLOB,
  created INTEGER NOT NULL
) WITHOUT ROWID;
CREATE INDEX logins_household ON logins (shard, household);

CREATE TABLE recoveries (
  shard INTEGER NOT NULL,
  household INTEGER NOT NULL,
  id TEXT NOT NULL UNIQUE,                -- SHA-256 of the recovery id
  wrapped BLOB NOT NULL,                  -- the household key, locked with the recovery code
  PRIMARY KEY (shard, household)
) WITHOUT ROWID;

CREATE TABLE joins (
  id TEXT PRIMARY KEY,
  code TEXT NOT NULL,                     -- shown on both screens
  secret TEXT NOT NULL,                   -- SHA-256 of the new TV's own secret: also its device's, once approved
  public_key TEXT NOT NULL,
  name TEXT NOT NULL,
  shard INTEGER,                          -- null: not recognised by a login, has to be found by its code
  household INTEGER,
  state TEXT NOT NULL DEFAULT 'waiting',  -- waiting, approved, refused
  device TEXT,
  approver_key TEXT,
  wrapped TEXT,
  expires INTEGER NOT NULL
) WITHOUT ROWID;
CREATE INDEX joins_code ON joins (code);
CREATE INDEX joins_household ON joins (shard, household);
CREATE INDEX joins_expires ON joins (expires);
