// The recruiter's own employer record (chat 11, E108, E117): join, read and edit. In R1 one recruiter owns one employer.
// Staff decide on it in server/staff/employers.js. There is no id in any path: a recruiter can only ever reach their own record.
import { randomBytes } from 'node:crypto';
import { HttpError } from './lib/http.js';
import { audit } from './lib/audit.js';

// A company address is the cheapest sign that someone works where they say. A free address needs a CAC number instead.
export const FREE_MAIL = new Set(['gmail.com', 'googlemail.com', 'yahoo.com', 'yahoo.co.uk', 'ymail.com', 'rocketmail.com', 'outlook.com', 'hotmail.com', 'live.com', 'msn.com',
  'icloud.com', 'me.com', 'proton.me', 'protonmail.com', 'aol.com', 'mail.com', 'gmx.com', 'zoho.com', 'yandex.com']);
export const EMPLOYER_LIMITS = { name: [2, 120], hiringFor: [3, 200], roleTitle: [2, 100], website: 200, cac: [3, 20], writesPerHour: 20 };
const FIELDS = ['name', 'website', 'hiringFor', 'roleTitle', 'cacNumber'];
const COLUMN = { name: 'name', website: 'website', hiringFor: 'hiring_for', roleTitle: 'role_title', cacNumber: 'cac_number' };
const WITH_REASON = new Set(['needs_info', 'not_approved', 'suspended']);
const HOUR = 3_600_000;
const bad = (message) => new HttpError(400, 'bad_employer', message);

// One tidy line: spaces collapsed, no control characters (these words end up in emails and staff screens).
const line = (v) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim() : '');
const text = (v, [min, max], what) => {
  const s = line(v);
  if (s.length < min || s.length > max || /[\u0000-\u001f\u007f]/.test(s)) throw bad(`${what} must be ${min} to ${max} characters, in plain text.`);
  return s;
};
function website(v) {
  const s = line(v);
  const fail = () => bad('Give your website starting with https://, like https://yourcompany.com.');
  if (!s || s.length > EMPLOYER_LIMITS.website) throw fail();
  let u;
  try { u = new URL(s); } catch { throw fail(); }
  if (u.protocol !== 'https:' || u.username || u.password || !u.hostname.includes('.') || /^[\d.]+$/.test(u.hostname)) throw fail();
  return u.pathname === '/' && !u.search && !u.hash ? u.origin : u.href;
}
function cac(v) {
  if (v === undefined || v === null || v === '') return null;
  const s = line(v).toUpperCase();
  const [min, max] = EMPLOYER_LIMITS.cac;
  if (typeof v !== 'string' || s.length < min || s.length > max || !/^[A-Z0-9][A-Z0-9 -]*$/.test(s)) throw bad('A CAC number is letters and digits, like RC123456.');
  return s;
}
const clean = {
  name: (v) => text(v, EMPLOYER_LIMITS.name, 'The employer name'),
  website,
  hiringFor: (v) => text(v, EMPLOYER_LIMITS.hiringFor, 'What you are hiring for'),
  roleTitle: (v) => text(v, EMPLOYER_LIMITS.roleTitle, 'Your job title'),
  cacNumber: cac,
};

const view = (e) => ({
  id: e.id, state: e.state, ...(WITH_REASON.has(e.state) && e.reason ? { reason: e.reason } : {}),
  name: e.name, website: e.website, hiringFor: e.hiring_for, roleTitle: e.role_title, cacNumber: e.cac_number,
});
// What the account call carries, so the app knows which screen to show without a second request.
export const employerBrief = (db, userId) => {
  const e = db.prepare('SELECT id, state, reason FROM employers WHERE owner_id = ?').get(userId);
  return e ? { id: e.id, state: e.state, ...(WITH_REASON.has(e.state) && e.reason ? { reason: e.reason } : {}) } : null;
};
const mine = (db, userId) => db.prepare('SELECT * FROM employers WHERE owner_id = ?').get(userId);
const body = (b) => (b && typeof b === 'object' && !Array.isArray(b) ? b : null);
const throttle = (limiter, user) => {
  if (!limiter.allow(`employer:user:${user.id}`, EMPLOYER_LIMITS.writesPerHour, HOUR)) throw new HttpError(429, 'too_many_attempts', 'Too many tries. Wait an hour and try again.');
};
const domainOf = (email) => String(email || '').split('@')[1]?.toLowerCase() || '';

export function getEmployer(ctx, user) {
  const e = mine(ctx.db, user.id);
  return { employer: e ? view(e) : null };
}

export function createEmployer(ctx, user, input, limiter) {
  const { db, now } = ctx;
  throttle(limiter, user);
  const b = body(input);
  if (!b) throw bad('Send your employer details.');
  if (mine(db, user.id)) throw new HttpError(409, 'already_joined', 'You have already joined as an employer. Open your status page to see where it stands.');
  const v = {};
  for (const k of FIELDS) v[k] = clean[k](b[k]);
  if (!v.cacNumber && FREE_MAIL.has(domainOf(user.email))) throw new HttpError(400, 'cac_required', 'Your email is a free address, so we need your CAC registration number, like RC123456.');
  const id = `emp_${randomBytes(9).toString('base64url')}`;
  const t = now();
  db.exec('BEGIN IMMEDIATE');
  try {
    if (mine(db, user.id)) throw new HttpError(409, 'already_joined', 'You have already joined as an employer. Open your status page to see where it stands.');
    db.prepare("INSERT INTO employers (id, state, owner_id, name, website, hiring_for, role_title, cac_number, created_at, updated_at) VALUES (?, 'pending', ?, ?, ?, ?, ?, ?, ?, ?)")
      .run(id, user.id, v.name, v.website, v.hiringFor, v.roleTitle, v.cacNumber, t, t);
    audit(ctx, { actorId: user.id, actorRole: 'recruiter', action: 'employer.created', subjectType: 'employer', subjectId: id, detail: {} });
    db.exec('COMMIT');
  } catch (err) { db.exec('ROLLBACK'); throw err; }
  return { employer: { id, state: 'pending' } };
}

export function patchEmployer(ctx, user, input, limiter) {
  const { db, now } = ctx;
  throttle(limiter, user);
  const b = body(input);
  const given = b ? FIELDS.filter((k) => Object.hasOwn(b, k)) : [];
  if (!given.length) throw bad('Send what you want to change.');
  db.exec('BEGIN IMMEDIATE');
  try {
    const e = mine(db, user.id);
    if (!e) throw new HttpError(404, 'no_employer', 'Join as an employer first.');
    if (e.state === 'suspended') throw new HttpError(409, 'closed', 'This employer is suspended, so it cannot be edited. The reason is on your status page. Email us if you think it is a mistake.');
    if (e.state === 'not_approved') throw new HttpError(409, 'closed', 'This application was not approved, so it cannot be edited. The reason is on your status page. Email us if you think it is a mistake.');
    const next = {};
    for (const k of given) next[k] = clean[k](b[k]);
    const changed = given.filter((k) => next[k] !== (e[COLUMN[k]] ?? null));
    if (!changed.length) throw bad('Nothing is different from what we already have. Change something first.');
    if (e.state === 'approved' && changed.some((k) => ['name', 'website', 'cacNumber'].includes(k))) throw new HttpError(409, 'locked', 'Your employer is approved, so its name, website and CAC number are fixed. Email us if one of them has to change.');
    const cacAfter = 'cacNumber' in next ? next.cacNumber : e.cac_number;
    if (!cacAfter && FREE_MAIL.has(domainOf(user.email))) throw new HttpError(400, 'cac_required', 'Your email is a free address, so we need your CAC registration number, like RC123456.');
    const to = e.state === 'needs_info' ? 'pending' : e.state;
    const t = now();
    const sets = changed.map((k) => `${COLUMN[k]} = ?`).join(', ');
    db.prepare(`UPDATE employers SET ${sets}, state = ?, updated_at = ? WHERE id = ?`).run(...changed.map((k) => next[k]), to, t, e.id);
    audit(ctx, { actorId: user.id, actorRole: 'recruiter', action: 'employer.updated', subjectType: 'employer', subjectId: e.id, detail: { fields: changed, from: e.state, to } });
    const out = view(db.prepare('SELECT * FROM employers WHERE id = ?').get(e.id));
    db.exec('COMMIT');
    return { employer: out };
  } catch (err) { db.exec('ROLLBACK'); throw err; }
}
