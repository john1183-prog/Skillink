// Opportunities, entered by an administrator (chat 10, E109) or posted by an approved employer (E133). Every field is checked
// here, and the apply address has to be a plain https address, because students are sent to it by a link.
// `employer` is set for a recruiter: they reach only their own listings, under their own company name, within limits.
import { randomBytes } from 'node:crypto';
import { HttpError } from '../lib/http.js';
import { audit } from '../lib/audit.js';
import { loadContent } from '../content/load.js';
import { note } from '../lib/ledger.js';

export const JOB_LIMITS = { title: [3, 120], company: [2, 80], url: 500, skills: 10, maxDays: 180, minMs: 60 * 60 * 1000 };
export const EMPLOYER_JOB_LIMITS = { open: 20, perDay: 10 };
const DAY = 86_400_000;
const CONTROL = /[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069\u200e\u200f]/;
const bad = (m) => new HttpError(400, 'bad_job', m);
// A listing has ended when its end is not after now. The table needs an end later than the start, so one ended in the very
// millisecond it began ends one millisecond on, and still counts as ended.
const ended = (j, t) => j.expires_at <= Math.max(j.listed_at + 1, t);
const view = (j, t) => ({ id: j.id, title: j.title, company: j.company, applyUrl: j.apply_url, requiredSkillIds: JSON.parse(j.required_skill_ids), listedAt: j.listed_at, expiresAt: j.expires_at, live: !ended(j, t) });

function oneLine(v, [min, max], what) {
  if (typeof v !== 'string' || CONTROL.test(v)) throw bad(`${what} must be plain text on one line.`);
  const s = v.trim();
  if (s.length < min || s.length > max) throw bad(`${what} must be ${min} to ${max} characters.`);
  return s;
}
function address(v) {
  if (typeof v !== 'string' || v.length > JOB_LIMITS.url || /[\s\u0000-\u001f]/.test(v)) throw bad('The apply address must be a web address without spaces, up to 500 characters.');
  let u;
  try { u = new URL(v); } catch { throw bad('The apply address is not a web address. Start it with https://.'); }
  const host = u.hostname;
  if (u.protocol !== 'https:' || u.username || u.password || !host.includes('.') || /^[\d.]+$/.test(host) || host.startsWith('[') || host.endsWith('.local') || host.endsWith('.internal')) throw bad('The apply address must start with https:// and name a public website (no logins, no numeric addresses).');
  return u.href;
}
function skills(v) {
  if (!Array.isArray(v) || v.length < 1 || v.length > JOB_LIMITS.skills || new Set(v).size !== v.length) throw bad('Choose 1 to 10 different skills.');
  const known = new Set(loadContent().skills.map((s) => s.id));
  if (!v.every((s) => typeof s === 'string' && known.has(s))) throw bad('One of the skills is not in the catalogue.');
  return v;
}
// Accepts a time in milliseconds or a date like 2027-03-31, which means the end of that day (UTC).
function expiry(v, t, listedAt) {
  const ms = typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) ? Date.parse(`${v}T23:59:59.999Z`) : v;
  if (!Number.isFinite(ms) || !Number.isInteger(ms)) throw bad('Give the last day the listing shows, for example 2027-03-31.');
  if (ms < t + JOB_LIMITS.minMs || ms <= listedAt) throw bad('The listing has to stay up for at least an hour from now.');
  if (ms > t + JOB_LIMITS.maxDays * DAY) throw bad(`A listing can stay up for ${JOB_LIMITS.maxDays} days at most. Come back and renew it.`);
  return ms;
}

export function listJobs({ db, now }, { state = 'all', limit = 50 } = {}) {
  const t = now();
  const where = state === 'live' ? 'WHERE expires_at > MAX(listed_at + 1, ?)' : state === 'expired' ? 'WHERE expires_at <= MAX(listed_at + 1, ?)' : 'WHERE ? IS NOT NULL';
  return { items: db.prepare(`SELECT * FROM jobs ${where} ORDER BY listed_at DESC, id LIMIT ?`).all(t, Math.min(Math.max(Number.parseInt(limit, 10) || 50, 1), 100)).map((j) => view(j, t)) };
}

export function listEmployerJobs({ db, now }, employer) {
  const t = now();
  return { items: db.prepare('SELECT * FROM jobs WHERE employer_id = ? ORDER BY listed_at DESC, id LIMIT 100').all(employer.id).map((j) => view(j, t)) };
}

export function createJob(ctx, actor, body, employer = null) {
  const { db, now } = ctx;
  const b = body && typeof body === 'object' ? body : {};
  const t = now();
  const row = { title: oneLine(b.title, JOB_LIMITS.title, 'The title'), company: employer ? employer.name : oneLine(b.company, JOB_LIMITS.company, 'The company'), apply_url: address(b.applyUrl), required: skills(b.requiredSkillIds), expires: expiry(b.expiresAt, t, 0) };
  const id = randomBytes(12).toString('base64url');
  db.exec('BEGIN IMMEDIATE');
  try {
    if (employer) {
      const n = db.prepare('SELECT COALESCE(SUM(expires_at > MAX(listed_at + 1, ?)), 0) open, COALESCE(SUM(listed_at > ?), 0) today FROM jobs WHERE employer_id = ?').get(t, t - DAY, employer.id);
      if (n.open >= EMPLOYER_JOB_LIMITS.open) throw new HttpError(429, 'job_limit', `You can have ${EMPLOYER_JOB_LIMITS.open} open listings. End one to add another.`);
      if (n.today >= EMPLOYER_JOB_LIMITS.perDay) throw new HttpError(429, 'job_limit', `You can add ${EMPLOYER_JOB_LIMITS.perDay} listings a day. Try again tomorrow.`);
    }
    db.prepare('INSERT INTO jobs (id, title, company, apply_url, required_skill_ids, listed_at, expires_at, created_by, employer_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)').run(id, row.title, row.company, row.apply_url, JSON.stringify(row.required), t, row.expires, actor.id, employer?.id ?? null);
    audit(ctx, { actorId: actor.id, actorRole: actor.role, action: 'job.created', subjectType: 'job', subjectId: id });
    db.exec('COMMIT');
  } catch (err) { db.exec('ROLLBACK'); throw err; }
  return { job: view(db.prepare('SELECT * FROM jobs WHERE id = ?').get(id), t) };
}

// An employer's lookup is limited to its own rows, so another's id answers like one that does not exist.
const find = (db, id, employer) => {
  const key = typeof id === 'string' ? id : '';
  const j = employer ? db.prepare('SELECT * FROM jobs WHERE id = ? AND employer_id = ?').get(key, employer.id) : db.prepare('SELECT * FROM jobs WHERE id = ?').get(key);
  if (!j) throw new HttpError(404, 'not_found', 'No such listing.');
  return j;
};

export function patchJob(ctx, actor, id, body, employer = null) {
  const { db, now } = ctx;
  const b = body && typeof body === 'object' ? body : {};
  const fields = ['title', 'company', 'applyUrl', 'requiredSkillIds', 'expiresAt'].filter((k) => b[k] !== undefined);
  if (employer && fields.includes('company')) throw bad('The company name comes from your employer account.');
  if (!fields.length) throw bad('Change at least one field.');
  const t = now();
  db.exec('BEGIN IMMEDIATE');
  try {
    const j = find(db, id, employer);
    if (ended(j, t)) throw new HttpError(409, 'job_expired', 'This listing has ended. Add it again as a new listing.');
    const next = {
      title: fields.includes('title') ? oneLine(b.title, JOB_LIMITS.title, 'The title') : j.title,
      company: fields.includes('company') ? oneLine(b.company, JOB_LIMITS.company, 'The company') : j.company,
      apply_url: fields.includes('applyUrl') ? address(b.applyUrl) : j.apply_url,
      required: fields.includes('requiredSkillIds') ? skills(b.requiredSkillIds) : JSON.parse(j.required_skill_ids),
      expires: fields.includes('expiresAt') ? expiry(b.expiresAt, t, j.listed_at) : j.expires_at,
    };
    db.prepare('UPDATE jobs SET title = ?, company = ?, apply_url = ?, required_skill_ids = ?, expires_at = ? WHERE id = ?').run(next.title, next.company, next.apply_url, JSON.stringify(next.required), next.expires, j.id);
    audit(ctx, { actorId: actor.id, actorRole: actor.role, action: 'job.updated', subjectType: 'job', subjectId: j.id, detail: { fields } });
    db.exec('COMMIT');
  } catch (err) { db.exec('ROLLBACK'); throw err; }
  return { job: view(db.prepare('SELECT * FROM jobs WHERE id = ?').get(id), t) };
}

// Ending a listing is safe to repeat: the second tap changes nothing and writes no second audit row.
export function expireJob(ctx, actor, id, employer = null) {
  const { db, now } = ctx;
  const t = now();
  db.exec('BEGIN IMMEDIATE');
  try {
    const j = find(db, id, employer);
    if (!ended(j, t)) {
      note(ctx, 'job', { job: j.id });
      db.prepare('UPDATE jobs SET expires_at = ? WHERE id = ?').run(Math.max(j.listed_at + 1, t), j.id);
      audit(ctx, { actorId: actor.id, actorRole: actor.role, action: 'job.expired', subjectType: 'job', subjectId: j.id });
    }
    db.exec('COMMIT');
  } catch (err) { db.exec('ROLLBACK'); throw err; }
  return { ok: true };
}
