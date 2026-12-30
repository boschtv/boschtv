-- The household key, locked with a key made from the provider login: a device with the same login gets in with it.
-- Empty for a login linked by an app of before 2.44, until one of the household's devices has a newer one.
ALTER TABLE logins ADD COLUMN wrapped BLOB;
