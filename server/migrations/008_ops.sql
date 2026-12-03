-- Curated opportunities, entered by staff. Recruiter-posted roles come in R2.
CREATE TABLE jobs (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  company TEXT NOT NULL,
  apply_url TEXT NOT NULL,
  required_skill_ids TEXT NOT NULL DEFAULT '[]',
  listed_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  created_by TEXT NOT NULL,
  CHECK (expires_at > listed_at)
);
CREATE INDEX jobs_live ON jobs(expires_at);

-- Reports: a problem with a question, a result, a listing or a recruiter. A person decides, with a reason.
CREATE TABLE reports (
  id TEXT PRIMARY KEY,
  state TEXT NOT NULL DEFAULT 'open' CHECK (state IN ('open', 'decided')),
  reporter_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  kind TEXT NOT NULL CHECK (kind IN ('question', 'result', 'listing', 'recruiter')),
  target_id TEXT NOT NULL,
  note TEXT NOT NULL DEFAULT '' CHECK (length(note) <= 1000),
  decision TEXT,
  reason TEXT,
  decided_by TEXT,
  created_at INTEGER NOT NULL,
  decided_at INTEGER,
  CHECK ((state = 'decided') = (decision IS NOT NULL AND length(trim(coalesce(reason, ''))) > 0))
);
CREATE INDEX reports_queue ON reports(state, created_at);

-- Insert-only record of every sensitive action. actor_id has no foreign key, so deleting an account leaves
-- nothing that points back to a person. detail holds ids, codes and reasons, never names or emails.
-- Rows can be deleted only once they are older than 24 months (the retention period).
CREATE TABLE audit_log (
  seq INTEGER PRIMARY KEY AUTOINCREMENT,
  at INTEGER NOT NULL,
  actor_id TEXT,
  actor_role TEXT NOT NULL,
  action TEXT NOT NULL,
  subject_type TEXT NOT NULL,
  subject_id TEXT NOT NULL,
  detail TEXT NOT NULL DEFAULT '{}'
);
CREATE INDEX audit_subject ON audit_log(subject_type, subject_id);
CREATE INDEX audit_actor ON audit_log(actor_id, at);
CREATE TRIGGER audit_log_no_update BEFORE UPDATE ON audit_log
BEGIN SELECT RAISE(ABORT, 'audit_log_is_insert_only'); END;
CREATE TRIGGER audit_log_keep_24_months BEFORE DELETE ON audit_log
WHEN OLD.at > (unixepoch('now') * 1000 - 63115200000)
BEGIN SELECT RAISE(ABORT, 'audit_log_is_insert_only'); END;

-- Counts only: no user id, no cookie, no address. One row per day, event and browser family.
CREATE TABLE event_counts (
  day TEXT NOT NULL,
  name TEXT NOT NULL,
  browser TEXT NOT NULL DEFAULT '',
  n INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (day, name, browser)
);
