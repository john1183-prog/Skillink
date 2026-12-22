-- A retired key still vouches for what it signed before it was retired. A leaked key must vouch for nothing.
ALTER TABLE signing_keys ADD COLUMN compromised_at INTEGER;
