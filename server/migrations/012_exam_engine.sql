-- Exam engine (chat 5, E49 to E58). Nothing already stored is touched.
-- A bank version is a per-skill counter that moves whenever the set of live, in-date exam questions for that skill
-- changes. A skill with no row is at version 1. Attempts and badges record the version they were drawn from.
CREATE TABLE bank_versions (
  skill_id TEXT PRIMARY KEY,
  version INTEGER NOT NULL CHECK (version >= 1),
  changed_at INTEGER NOT NULL
);
-- A candidate's standing extra-time setting (25, 50 or 100 percent, no reason asked). It is copied onto each paper
-- when the paper is issued, so changing it never moves the clock of a paper already running.
ALTER TABLE users ADD COLUMN extra_time_pct INTEGER NOT NULL DEFAULT 0 CHECK (extra_time_pct IN (0, 25, 50, 100));
-- One contest per attempt, ever: the database says so, not only the code.
CREATE UNIQUE INDEX contests_once ON contests(attempt_id);
CREATE INDEX holds_attempt ON holds(attempt_id);
