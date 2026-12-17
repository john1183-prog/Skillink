-- Chat 11. A recruiter's own list of recent passport checks ("Recent checks" in the personal-data inventory). It points at the
-- person checked by id, never by a copy of the name, so it goes when either account goes and a changed name is never stale.
-- Failed checks are counted by the rate limiter only; nothing about them is kept. Rows older than 12 months are swept.
CREATE TABLE recruiter_checks (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  recruiter_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  candidate_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  badge_count INTEGER NOT NULL,        -- how many of the badges shown counted at that moment
  at INTEGER NOT NULL
);
CREATE INDEX recruiter_checks_by_recruiter ON recruiter_checks(recruiter_id, at DESC, id DESC);
