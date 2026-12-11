-- Chat 8. One badge per attempt, and the insert-only log of every issue, renewal and revoke (ruling 7).
CREATE UNIQUE INDEX badges_one_per_attempt ON badges(attempt_id);

-- The signed status list is built from this log and from nothing else, so a badge stays revoked after its person has
-- gone. It holds a random badge id and a position, never a user id. Like the audit log it is insert-only, and rows can
-- be deleted only once they are 24 months old (a badge lasts 12, so by then no token it signed can still verify).
CREATE TABLE badge_log (
  seq INTEGER PRIMARY KEY AUTOINCREMENT,
  at INTEGER NOT NULL,
  badge_seq INTEGER NOT NULL,         -- the badge's position in the status list
  badge_id TEXT NOT NULL,
  event TEXT NOT NULL CHECK (event IN ('issued', 'superseded', 'revoked', 'erased')),
  actor_role TEXT NOT NULL CHECK (actor_role IN ('system', 'candidate', 'reviewer', 'admin')),
  reason TEXT NOT NULL DEFAULT ''
);
CREATE INDEX badge_log_position ON badge_log(badge_seq);
CREATE TRIGGER badge_log_no_update BEFORE UPDATE ON badge_log
BEGIN SELECT RAISE(ABORT, 'badge_log_is_insert_only'); END;
CREATE TRIGGER badge_log_keep_24_months BEFORE DELETE ON badge_log
WHEN OLD.at > (unixepoch('now') * 1000 - 63115200000)
BEGIN SELECT RAISE(ABORT, 'badge_log_is_insert_only'); END;
