-- Questions. Careers and skills are validated files in the repo, so skill_id is checked in code, not by a key.
-- A question sits in exactly one bank: practice (public, on the phone) or exam (secret, server only).
CREATE TABLE items (
  id TEXT PRIMARY KEY,
  state TEXT NOT NULL DEFAULT 'draft' CHECK (state IN ('draft', 'in_review', 'approved', 'live', 'overdue', 'reported', 'retired')),
  skill_id TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('mcq', 'calc', 'predict', 'spot_bug', 'order')),
  body TEXT NOT NULL,                 -- stem, options and number ranges (JSON)
  answer_key TEXT NOT NULL,           -- JSON. For exam-bank items it never leaves the server.
  explanation TEXT NOT NULL DEFAULT '',
  sources TEXT NOT NULL DEFAULT '[]',
  difficulty INTEGER NOT NULL DEFAULT 2 CHECK (difficulty BETWEEN 1 AND 3),
  bank TEXT CHECK (bank IN ('practice', 'exam')),
  bank_version INTEGER,
  author_id TEXT NOT NULL,            -- the person responsible; an AI draft is credited to whoever submitted it
  ai_assisted INTEGER NOT NULL DEFAULT 0 CHECK (ai_assisted IN (0, 1)),
  review_by INTEGER,                  -- set when the question goes live
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  CHECK (state IN ('draft', 'in_review', 'retired') OR bank IS NOT NULL),
  CHECK (state != 'live' OR review_by IS NOT NULL)
);
CREATE INDEX items_pool ON items(skill_id, bank, state);

-- Every review decision, with the note that is required on each one.
CREATE TABLE item_reviews (
  id TEXT PRIMARY KEY,
  item_id TEXT NOT NULL REFERENCES items(id) ON DELETE CASCADE,
  reviewer_id TEXT NOT NULL,
  decision TEXT NOT NULL CHECK (decision IN ('approve', 'needs_change', 'retire')),
  note TEXT NOT NULL CHECK (length(trim(note)) > 0),
  at INTEGER NOT NULL
);
CREATE INDEX item_reviews_item ON item_reviews(item_id, at);
