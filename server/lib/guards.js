import { HttpError } from './http.js';

// Staff endpoints accept only a session that was started at the staff door (via = 'staff') by a reviewer or
// admin (E25). A reviewer or admin who signed in any other way is refused like any other wrong kind of account.
export function staffSession(session, ...roles) {
  if (!session) throw new HttpError(401, 'unauthorized', 'Sign in first.');
  const allowed = roles.length ? roles : ['reviewer', 'admin'];
  if (session.via !== 'staff' || !allowed.includes(session.user.role)) {
    throw new HttpError(403, 'forbidden_role', 'This is not available to your kind of account.');
  }
  return session;
}
