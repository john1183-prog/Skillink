-- Content system (chat 4, E39 to E47). Existing rows keep a NULL hash, so nothing already stored is touched.
-- stem_hash is SHA-256 of the normalised stem and code, so the same question cannot sit in one skill twice
-- (a retired one does not count, so a question can be brought back by importing it again).
ALTER TABLE items ADD COLUMN stem_hash TEXT;
CREATE UNIQUE INDEX items_no_duplicates ON items(skill_id, stem_hash) WHERE stem_hash IS NOT NULL AND state != 'retired';
-- The review queue and the expiry job both look up by state and date.
CREATE INDEX items_review_queue ON items(state, created_at);
CREATE INDEX items_review_by ON items(state, review_by);
