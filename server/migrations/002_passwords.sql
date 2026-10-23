-- Optional passwords. Only a salted scrypt hash is stored, never the password itself.
ALTER TABLE users ADD COLUMN password_hash TEXT;

-- How a session began: 'code' (emailed code) or 'password'.
ALTER TABLE sessions ADD COLUMN via TEXT NOT NULL DEFAULT 'code';
