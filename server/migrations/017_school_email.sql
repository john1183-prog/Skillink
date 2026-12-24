-- A second, verified school address raises the identity level on badges (rule 8, E140).
ALTER TABLE users ADD COLUMN school_email TEXT;
CREATE UNIQUE INDEX users_school_email ON users(school_email) WHERE school_email IS NOT NULL;
-- One live code per account. Only a keyed hash of the code is stored.
CREATE TABLE school_codes (
  user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  email TEXT NOT NULL,
  code_hash TEXT NOT NULL,
  expires_at INTEGER NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 0,
  sent_at INTEGER NOT NULL
);
