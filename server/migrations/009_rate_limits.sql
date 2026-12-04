-- Rate-limit counters, so limits survive a restart (E6). The key is a SHA-256 of the limit name and the
-- address, email or code it counts, so this table holds no readable personal data. Expired rows are swept.
CREATE TABLE rate_buckets (
  key TEXT PRIMARY KEY,
  count INTEGER NOT NULL,
  reset_at INTEGER NOT NULL
);
CREATE INDEX rate_buckets_reset ON rate_buckets(reset_at);
