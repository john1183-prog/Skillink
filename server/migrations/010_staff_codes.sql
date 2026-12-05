-- The emailed code of the staff door (E25). A row exists only after a correct staff password, so "has a row"
-- is the flag that the password step happened. It is a separate table from login_codes, so a code asked for at
-- a public door can never be used at /staff/verify, and a staff code can never be used at a public door.
-- Deleting the account removes the row. Only a keyed hash of the code is stored.
CREATE TABLE staff_codes (
  user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  code_hash TEXT NOT NULL,
  expires_at INTEGER NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 0,
  sent_at INTEGER NOT NULL
);
