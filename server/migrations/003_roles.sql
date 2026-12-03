-- Roles (design lock, section 2). One account has one role, fixed when it is made.
ALTER TABLE users ADD COLUMN role TEXT NOT NULL DEFAULT 'candidate'
  CHECK (role IN ('candidate', 'recruiter', 'reviewer', 'admin', 'institution'));
CREATE INDEX users_role ON users(role);
CREATE TRIGGER users_role_is_fixed BEFORE UPDATE OF role ON users
WHEN NEW.role IS NOT OLD.role
BEGIN SELECT RAISE(ABORT, 'role_is_fixed'); END;

-- The door an emailed code was asked from. It decides only the role of a brand-new account.
ALTER TABLE login_codes ADD COLUMN door TEXT NOT NULL DEFAULT 'student' CHECK (door IN ('student', 'recruiter'));
