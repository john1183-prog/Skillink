-- Employers. In R1 one recruiter owns one employer; teams and seats come in R2.
CREATE TABLE employers (
  id TEXT PRIMARY KEY,
  state TEXT NOT NULL DEFAULT 'pending' CHECK (state IN ('pending', 'needs_info', 'approved', 'suspended', 'not_approved')),
  owner_id TEXT NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
  name TEXT NOT NULL CHECK (length(trim(name)) > 0),
  website TEXT NOT NULL,
  hiring_for TEXT NOT NULL,
  role_title TEXT NOT NULL,
  cac_number TEXT,
  reason TEXT,                        -- the written reason for the latest decision
  decided_by TEXT,
  decided_at INTEGER,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  CHECK (state IN ('pending', 'approved') OR length(trim(coalesce(reason, ''))) > 0)
);

-- Whether a candidate can be found, and which badges recruiters may see. `handle` is the opaque id recruiters
-- use instead of the user id. It resolves only while the candidate is discoverable and has not blocked the employer.
CREATE TABLE candidate_visibility (
  user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  discoverable INTEGER NOT NULL DEFAULT 0 CHECK (discoverable IN (0, 1)),
  handle TEXT NOT NULL UNIQUE,
  shown_badge_ids TEXT NOT NULL DEFAULT '[]',
  updated_at INTEGER NOT NULL
);

CREATE TABLE employer_views (
  employer_id TEXT NOT NULL REFERENCES employers(id) ON DELETE CASCADE,
  candidate_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  at INTEGER NOT NULL
);
CREATE INDEX employer_views_candidate ON employer_views(candidate_id, at);
CREATE INDEX employer_views_employer ON employer_views(employer_id, at);

CREATE TABLE employer_blocks (
  candidate_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  employer_id TEXT NOT NULL REFERENCES employers(id) ON DELETE CASCADE,
  at INTEGER NOT NULL,
  PRIMARY KEY (candidate_id, employer_id)
);

CREATE TABLE shortlist_entries (
  employer_id TEXT NOT NULL REFERENCES employers(id) ON DELETE CASCADE,
  candidate_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  added_at INTEGER NOT NULL,
  PRIMARY KEY (employer_id, candidate_id)
);

-- An invite goes to the candidate by email. Skillink never sees the reply.
CREATE TABLE invites (
  id TEXT PRIMARY KEY,
  state TEXT NOT NULL DEFAULT 'sent' CHECK (state IN ('sent', 'declined', 'blocked')),
  employer_id TEXT NOT NULL REFERENCES employers(id) ON DELETE CASCADE,
  candidate_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role_title TEXT NOT NULL CHECK (length(trim(role_title)) BETWEEN 1 AND 100),
  message TEXT NOT NULL CHECK (length(message) <= 500),
  reply_to TEXT NOT NULL,
  sent_at INTEGER NOT NULL,
  decided_at INTEGER
);
CREATE INDEX invites_candidate ON invites(candidate_id, sent_at);
CREATE INDEX invites_employer ON invites(employer_id, sent_at);
