-- Exam attempts. All deadlines use the server clock; times are Unix milliseconds in UTC.
CREATE TABLE attempts (
  id TEXT PRIMARY KEY,
  state TEXT NOT NULL DEFAULT 'issued' CHECK (state IN ('issued', 'in_progress', 'submitted', 'graded', 'held', 'final', 'contested')),
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  skill_id TEXT NOT NULL,
  bank_version INTEGER NOT NULL,
  blueprint TEXT NOT NULL,            -- the difficulty mix and counts, fixed before the attempt
  pass_mark INTEGER NOT NULL CHECK (pass_mark BETWEEN 1 AND 100),
  extra_time_ms INTEGER NOT NULL DEFAULT 0 CHECK (extra_time_ms >= 0),
  proof_level TEXT NOT NULL DEFAULT 'online_quiz_unsupervised',
  issued_at INTEGER NOT NULL,
  started_at INTEGER,
  deadline_at INTEGER NOT NULL,
  submitted_at INTEGER,
  graded_at INTEGER,
  final_at INTEGER,
  score INTEGER CHECK (score BETWEEN 0 AND 100),
  passed INTEGER CHECK (passed IN (0, 1)),
  topics_to_review TEXT NOT NULL DEFAULT '[]',
  next_attempt_at INTEGER,
  signals TEXT NOT NULL DEFAULT '{}'  -- integrity signals: logged, never change a score
);
CREATE INDEX attempts_user_skill ON attempts(user_id, skill_id, issued_at);
CREATE INDEX attempts_open ON attempts(state, deadline_at);
-- One running attempt per person and skill, enforced here and not only in code.
CREATE UNIQUE INDEX attempts_one_running ON attempts(user_id, skill_id) WHERE state IN ('issued', 'in_progress');

-- The paper: which questions, in which order, with which fresh numbers. It also records what a person has seen.
CREATE TABLE attempt_items (
  attempt_id TEXT NOT NULL REFERENCES attempts(id) ON DELETE CASCADE,
  position INTEGER NOT NULL,
  item_id TEXT NOT NULL REFERENCES items(id),
  params TEXT NOT NULL DEFAULT '{}',
  PRIMARY KEY (attempt_id, position),
  UNIQUE (attempt_id, item_id)
);
CREATE INDEX attempt_items_item ON attempt_items(item_id);

CREATE TABLE answers (
  attempt_id TEXT NOT NULL,
  item_id TEXT NOT NULL,
  response TEXT NOT NULL,
  elapsed_ms INTEGER NOT NULL CHECK (elapsed_ms >= 0),
  seq INTEGER NOT NULL DEFAULT 0,     -- the phone's counter, so a late retry never overwrites a newer answer
  client_at INTEGER NOT NULL,
  received_at INTEGER NOT NULL,
  correct INTEGER CHECK (correct IN (0, 1)),
  PRIMARY KEY (attempt_id, item_id),
  FOREIGN KEY (attempt_id, item_id) REFERENCES attempt_items(attempt_id, item_id) ON DELETE CASCADE
);

-- A Hold: a strong integrity signal waits for a person. The candidate may reply.
CREATE TABLE holds (
  id TEXT PRIMARY KEY,
  attempt_id TEXT NOT NULL REFERENCES attempts(id) ON DELETE CASCADE,
  state TEXT NOT NULL DEFAULT 'open' CHECK (state IN ('open', 'decided')),
  signal TEXT NOT NULL,
  candidate_reply TEXT,
  replied_at INTEGER,
  decision TEXT CHECK (decision IN ('release', 'uphold')),
  reason TEXT,
  decided_by TEXT,
  opened_at INTEGER NOT NULL,
  decided_at INTEGER,
  CHECK ((state = 'decided') = (decision IS NOT NULL AND length(trim(coalesce(reason, ''))) > 0))
);
CREATE UNIQUE INDEX holds_one_open ON holds(attempt_id) WHERE state = 'open';

-- A contest: the candidate asks a person to look again, within 14 days of the result.
CREATE TABLE contests (
  id TEXT PRIMARY KEY,
  attempt_id TEXT NOT NULL REFERENCES attempts(id) ON DELETE CASCADE,
  state TEXT NOT NULL DEFAULT 'open' CHECK (state IN ('open', 'decided')),
  note TEXT NOT NULL CHECK (length(trim(note)) > 0),
  outcome TEXT CHECK (outcome IN ('upheld', 'overturned')),
  reason TEXT,
  decided_by TEXT,
  opened_at INTEGER NOT NULL,
  decided_at INTEGER,
  CHECK ((state = 'decided') = (outcome IS NOT NULL AND length(trim(coalesce(reason, ''))) > 0))
);
CREATE UNIQUE INDEX contests_one_open ON contests(attempt_id) WHERE state = 'open';
