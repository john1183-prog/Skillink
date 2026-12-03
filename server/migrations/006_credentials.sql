-- Badges. The id is 16 random bytes, base64url, and is also the public id on /b/:id. `seq` is the badge's
-- position in the signed status list; AUTOINCREMENT means a position is never reused.
CREATE TABLE badges (
  seq INTEGER PRIMARY KEY AUTOINCREMENT,
  id TEXT NOT NULL UNIQUE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  skill_id TEXT NOT NULL,
  attempt_id TEXT NOT NULL REFERENCES attempts(id) ON DELETE CASCADE,
  proof_level TEXT NOT NULL DEFAULT 'online_quiz_unsupervised',
  identity_level TEXT NOT NULL DEFAULT 'email' CHECK (identity_level IN ('email', 'school_email')),
  bank_version INTEGER NOT NULL,
  issued_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  revoked_at INTEGER,
  revoke_reason TEXT,
  superseded_by TEXT REFERENCES badges(id),
  key_id TEXT NOT NULL,
  jws TEXT NOT NULL,                  -- the signed token, exactly as issued
  CHECK (expires_at > issued_at),
  CHECK ((revoked_at IS NULL) = (revoke_reason IS NULL))
);
CREATE INDEX badges_user ON badges(user_id, skill_id);

-- Public keys only. The private key lives in a server secret and never in this database.
CREATE TABLE signing_keys (
  key_id TEXT PRIMARY KEY,
  public_key TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  retired_at INTEGER                  -- a retired key stays, so old badges still verify
);

-- Share links. The id is 16 random bytes, base64url, and is the public id on /p/:id.
CREATE TABLE share_links (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  badge_ids TEXT NOT NULL,            -- JSON array of the badges the candidate chose to show
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  revoked_at INTEGER,
  CHECK (expires_at > created_at)
);
CREATE INDEX share_links_user ON share_links(user_id);

-- When a link was opened, never by whom: no address, no browser, no account.
CREATE TABLE link_opens (
  link_id TEXT NOT NULL REFERENCES share_links(id) ON DELETE CASCADE,
  at INTEGER NOT NULL
);
CREATE INDEX link_opens_link ON link_opens(link_id, at);
