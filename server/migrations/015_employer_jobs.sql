-- Approved recruiters post their own listings (the owner's decision, 22 Dec 2026). NULL means staff entered it.
-- Deleting a recruiter's account removes their employer, and with it their listings.
ALTER TABLE jobs ADD COLUMN employer_id TEXT REFERENCES employers(id) ON DELETE CASCADE;
CREATE INDEX jobs_employer ON jobs(employer_id, listed_at);
