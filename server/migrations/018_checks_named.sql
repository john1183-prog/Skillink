-- A check that hid the person's name (a withdrawn or unverifiable badge) keeps it hidden in the recruiter's list
-- of recent checks too.
ALTER TABLE recruiter_checks ADD COLUMN named INTEGER NOT NULL DEFAULT 1;
