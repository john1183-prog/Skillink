// Who may open which screen, and where each kind of account lands. Pure functions, so tests can cover them.
export const STUDENT_ROLES = ['guest', 'candidate'];
export const STAFF_ROLES = ['reviewer', 'admin'];

// The screens an account can land on, with the roles each lets in. Every role must have a landing that admits it.
export const LANDING_ROLES = { '/': STUDENT_ROLES, '/hire': ['recruiter'], '/staff/home': STAFF_ROLES };

export const landingFor = (user) => {
  if (user && user.role === 'recruiter') return '/hire';
  if (user && STAFF_ROLES.includes(user.role)) return '/staff/home';
  return '/';
};

export const signinFor = (pathname) => (pathname.startsWith('/hire') ? '/hire/signin' : pathname.startsWith('/staff') ? '/staff' : '/signin');

// Returns a path to send the person to, or null to let them in.
export function guardTarget(url, roles, user) {
  if (roles.includes(user ? user.role : 'guest')) return null;
  if (!user) return signinFor(url.pathname) + '?next=' + encodeURIComponent(url.pathname + url.search);
  return landingFor(user);
}
