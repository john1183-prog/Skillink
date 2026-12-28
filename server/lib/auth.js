import { isSchoolEmail } from '../../web/js/shared/school.js';
import { note } from './ledger.js';
import { eraseBadgesOf } from '../credentials/log.js';
import { createHash, createHmac, randomBytes, randomInt, randomUUID, scrypt as scryptCallback, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';

const scrypt = promisify(scryptCallback);

export const CODE_TTL_MS = 10 * 60 * 1000;
export const RESEND_AFTER_MS = 30 * 1000;
export const MAX_CODE_ATTEMPTS = 5;
export const SESSION_TTL_MS = 90 * 24 * 60 * 60 * 1000;
// A staff session is short and is never renewed: staff sign in again each working day (E29).
export const STAFF_SESSION_TTL_MS = 12 * 60 * 60 * 1000;
// A staff session also ends after 30 minutes without a request (E106). Only the 12-hour limit above ever ends it otherwise;
// activity moves last_seen_at and never expires_at, so being busy cannot stretch the day.
export const STAFF_IDLE_MS = 30 * 60 * 1000;
const DAY = 24 * 60 * 60 * 1000;

// Password hashing: scrypt (built into Node, so no dependency), a random salt per password, and a
// self-describing stored form `scrypt$N$r$p$salt$hash` so the cost can be raised later and old
// hashes upgraded the next time their owner signs in. N=32768, r=8, p=3 is an OWASP-listed setting
// that needs about 32 MiB per hash, which a small server can afford.
export const SCRYPT = { N: 32768, r: 8, p: 3 };
const KEY_BYTES = 32;
const MAX_PARALLEL_HASHES = 2;
let activeHashes = 0;
const hashQueue = [];

// Limits how many hashes run at once so a burst of sign-ins cannot exhaust memory.
async function hashSlot(work) {
  if (activeHashes >= MAX_PARALLEL_HASHES) await new Promise((resolve) => hashQueue.push(resolve)); // the finisher hands its slot over
  else activeHashes += 1;
  try {
    return await work();
  } finally {
    const next = hashQueue.shift();
    if (next) next();
    else activeHashes -= 1;
  }
}

const prepare = (password) => password.normalize('NFKC');
const memoryFor = ({ N, r }) => 128 * N * r * 2 + 1024 * 1024;
const derive = (password, salt, length, { N, r, p }) =>
  hashSlot(() => scrypt(prepare(password), salt, length, { N, r, p, maxmem: memoryFor({ N, r }) }));

export async function hashPassword(password, params = SCRYPT) {
  const salt = randomBytes(16);
  const key = await derive(password, salt, KEY_BYTES, params);
  return ['scrypt', params.N, params.r, params.p, salt.toString('base64'), key.toString('base64')].join('$');
}

function parseHash(stored) {
  const parts = typeof stored === 'string' ? stored.split('$') : [];
  if (parts.length !== 6 || parts[0] !== 'scrypt') return null;
  const [N, r, p] = parts.slice(1, 4).map(Number);
  if (![N, r, p].every((n) => Number.isInteger(n) && n > 0)) return null;
  return { N, r, p, salt: Buffer.from(parts[4], 'base64'), key: Buffer.from(parts[5], 'base64') };
}

// With no stored hash (unknown email, or an account without a password) it still does the full
// amount of work, so response time does not reveal which addresses have accounts.
export async function verifyPassword(stored, password, params = SCRYPT) {
  const parsed = parseHash(stored);
  const target = parsed || { ...params, salt: Buffer.alloc(16), key: Buffer.alloc(KEY_BYTES) };
  const key = await derive(password, target.salt, target.key.length, target);
  return Boolean(parsed) && key.length === target.key.length && timingSafeEqual(key, target.key);
}

export function needsRehash(stored, params = SCRYPT) {
  const parsed = parseHash(stored);
  return !parsed || parsed.N !== params.N || parsed.r !== params.r || parsed.p !== params.p;
}

const COMMON_PASSWORDS = new Set([
  'password', 'password1', 'password12', 'password123', 'passw0rd', 'p@ssw0rd', '12345678', '123456789', '1234567890',
  '11111111', '00000000', 'qwerty123', 'qwertyui', 'qwertyuiop', '1q2w3e4r', '1q2w3e4r5t', 'iloveyou', 'iloveyou1',
  'admin123', 'administrator', 'welcome1', 'welcome123', 'letmein123', 'abc12345', 'abcd1234', 'monkey123', 'dragon123',
  'football1', 'sunshine1', 'princess1', 'superman1', 'nigeria1', 'nigeria123', 'lagos1234', 'skillink1', 'skillink123',
  'changeme', 'trustno1', 'whatever1', 'test1234', 'asdfghjkl', 'zxcvbnm123', 'master123', 'login1234', 'access123',
]);

// Length matters more than rules, so this only checks length and the most obvious bad choices.
// Returns a reason code, or null when the password is acceptable.
// Common choices that are long enough to pass the length rule. A repeated short chunk is refused separately.
const LONG_COMMON = new Set(['passwordpassword', 'iloveyouiloveyou', 'qwertyuiopasdfghjkl', 'abcdefghijklmnop', '1q2w3e4r5t6y7u8i9o0p', 'letmeinletmeinletmein']);

export function passwordProblem(password, email = '') {
  if (typeof password !== 'string') return 'too_short';
  const p = prepare(password);
  if ([...p].length < 15) return 'too_short';
  if (p.length > 128) return 'too_long';
  const lower = p.toLowerCase();
  const local = email.split('@')[0];
  if (lower === email || (local.length >= 4 && lower === local)) return 'same_as_email';
  if (COMMON_PASSWORDS.has(lower) || LONG_COMMON.has(lower) || /^(.{1,4})\1+$/.test(p) || /^(0123456789|1234567890|9876543210)+\d{0,9}$/.test(p)) return 'too_common';
  return null;
}

// One plain address: no quoting, brackets, list characters or stray dots, so one mailbox cannot be written many ways.
const EMAIL = /^[^\s@<>()[\]\\,;:"\u0000-\u001f\u007f]+@[^\s@<>()[\]\\,;:"./\u0000-\u001f\u007f]+(\.[^\s@<>()[\]\\,;:"./\u0000-\u001f\u007f]+)+$/;
export function normalizeEmail(raw) {
  if (typeof raw !== 'string') return null;
  const email = raw.trim().toLowerCase();
  if (email.length > 254 || !EMAIL.test(email)) return null;
  return email;
}

const hmac = (secret, email, code) => createHmac('sha256', secret).update(`${email}\n${code}`).digest('hex');
const sha256 = (value) => createHash('sha256').update(value).digest('hex');

// Seconds until another code may be requested for this email (0 when allowed now).
export function cooldownLeft({ db, now }, email) {
  const row = db.prepare('SELECT sent_at FROM login_codes WHERE email = ?').get(email);
  if (!row) return 0;
  const left = RESEND_AFTER_MS - (now() - row.sent_at);
  return left > 0 ? Math.ceil(left / 1000) : 0;
}

// Creates (or replaces) the live code for an email. Returns the code, or the seconds to wait.
export function issueCode({ db, secret, now }, email, door = 'student') {
  const t = now();
  const existing = db.prepare('SELECT sent_at FROM login_codes WHERE email = ?').get(email);
  if (existing && t - existing.sent_at < RESEND_AFTER_MS) {
    return { wait: Math.ceil((RESEND_AFTER_MS - (t - existing.sent_at)) / 1000) };
  }
  const code = String(randomInt(0, 1_000_000)).padStart(6, '0');
  db.prepare(
    `INSERT INTO login_codes (email, code_hash, expires_at, attempts, sent_at, door) VALUES (?, ?, ?, 0, ?, ?)
     ON CONFLICT(email) DO UPDATE SET code_hash = excluded.code_hash, expires_at = excluded.expires_at, attempts = 0, sent_at = excluded.sent_at, door = excluded.door`,
  ).run(email, hmac(secret, email, code), t + CODE_TTL_MS, t, door);
  return { code };
}

export function dropCode({ db }, email) {
  db.prepare('DELETE FROM login_codes WHERE email = ?').run(email);
}

// The staff door's code (E25). One live code per staff account, kept apart from the public sign-in codes.
const staffHmac = (secret, email, code) => createHmac('sha256', secret).update(`staff\n${email}\n${code}`).digest('hex');

// Seconds until another staff code may be sent for this account (0 when allowed now).
export function staffCooldownLeft({ db, now }, userId) {
  const row = db.prepare('SELECT sent_at FROM staff_codes WHERE user_id = ?').get(userId);
  const left = row ? RESEND_AFTER_MS - (now() - row.sent_at) : 0;
  return left > 0 ? Math.ceil(left / 1000) : 0;
}

export function issueStaffCode({ db, secret, now }, userId, email) {
  const t = now();
  const code = String(randomInt(0, 1_000_000)).padStart(6, '0');
  db.prepare(
    `INSERT INTO staff_codes (user_id, code_hash, expires_at, attempts, sent_at) VALUES (?, ?, ?, 0, ?)
     ON CONFLICT(user_id) DO UPDATE SET code_hash = excluded.code_hash, expires_at = excluded.expires_at, attempts = 0, sent_at = excluded.sent_at`,
  ).run(userId, staffHmac(secret, email, code), t + CODE_TTL_MS, t);
  return code;
}

export function dropStaffCode({ db }, userId) {
  db.prepare('DELETE FROM staff_codes WHERE user_id = ?').run(userId);
}

// True or false and nothing else: a missing code, an expired one and a wrong one are the same answer.
// `userId` is null for an email that is not a staff account; the same work is still done.
export function checkStaffCode({ db, secret, now }, userId, email, code) {
  const row = userId ? db.prepare('SELECT * FROM staff_codes WHERE user_id = ?').get(userId) : null;
  const given = Buffer.from(staffHmac(secret, email, code));
  const wanted = Buffer.from(row ? row.code_hash : staffHmac(secret, email, 'none'));
  const match = given.length === wanted.length && timingSafeEqual(given, wanted);
  if (!row) return false;
  if (now() > row.expires_at) {
    dropStaffCode({ db }, userId);
    return false;
  }
  if (match) {
    dropStaffCode({ db }, userId);
    return true;
  }
  if (row.attempts + 1 >= MAX_CODE_ATTEMPTS) dropStaffCode({ db }, userId);
  else db.prepare('UPDATE staff_codes SET attempts = ? WHERE user_id = ?').run(row.attempts + 1, userId);
  return false;
}

// Returns { ok: true } or { ok: false, reason: 'invalid' | 'expired' | 'none', attemptsLeft? }.
export function checkCode({ db, secret, now }, email, code) {
  const row = db.prepare('SELECT * FROM login_codes WHERE email = ?').get(email);
  if (!row) return { ok: false, reason: 'none' };
  if (now() > row.expires_at) {
    dropCode({ db }, email);
    return { ok: false, reason: 'expired' };
  }
  const given = Buffer.from(hmac(secret, email, code));
  const wanted = Buffer.from(row.code_hash);
  if (given.length === wanted.length && timingSafeEqual(given, wanted)) {
    dropCode({ db }, email);
    return { ok: true, door: row.door };
  }
  const attempts = row.attempts + 1;
  if (attempts >= MAX_CODE_ATTEMPTS) {
    dropCode({ db }, email);
    return { ok: false, reason: 'invalid', attemptsLeft: 0 };
  }
  db.prepare('UPDATE login_codes SET attempts = ? WHERE email = ?').run(attempts, email);
  return { ok: false, reason: 'invalid', attemptsLeft: MAX_CODE_ATTEMPTS - attempts };
}

export function findOrCreateUser({ db, now }, email, role = 'candidate') {
  const found = db.prepare('SELECT * FROM users WHERE email = ?').get(email);
  if (found) return { user: found, isNew: false };
  const t = now();
  const user = { id: randomUUID(), email, profile: '{}', created_at: t, last_seen_at: t, role };
  db.prepare('INSERT INTO users (id, email, profile, created_at, last_seen_at, role) VALUES (?, ?, ?, ?, ?, ?)').run(
    user.id, email, user.profile, t, t, role,
  );
  return { user, isNew: true };
}

export function createSession({ db, now }, userId, userAgent, via = 'code') {
  const token = randomBytes(32).toString('base64url');
  const t = now();
  const ttl = via === 'staff' ? STAFF_SESSION_TTL_MS : SESSION_TTL_MS;
  db.prepare(
    'INSERT INTO sessions (id, user_id, created_at, last_seen_at, expires_at, user_agent, via) VALUES (?, ?, ?, ?, ?, ?, ?)',
  ).run(sha256(token), userId, t, t, t + ttl, String(userAgent || '').slice(0, 200), via);
  return { token, expiresAt: t + ttl };
}

// Looks up the session behind a cookie token. Active sessions are renewed at most once a day.
export function getSession({ db, now }, token) {
  if (!token) return null;
  const id = sha256(token);
  const row = db.prepare(
    `SELECT s.id AS session_id, s.expires_at, s.last_seen_at AS session_seen, s.created_at AS session_created, s.via, u.*
     FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.id = ?`,
  ).get(id);
  if (!row) return null;
  const t = now();
  if (t > row.expires_at) {
    db.prepare('DELETE FROM sessions WHERE id = ?').run(id);
    return null;
  }
  if (row.via === 'staff') {
    if (t - row.session_seen > STAFF_IDLE_MS) {
      db.prepare('DELETE FROM sessions WHERE id = ?').run(id);
      return null;
    }
    if (t - row.session_seen > 5000) db.prepare('UPDATE sessions SET last_seen_at = ? WHERE id = ?').run(t, id);
  }
  const renewed = row.via !== 'staff' && t - row.session_seen > DAY;
  if (renewed) {
    db.prepare('UPDATE sessions SET last_seen_at = ?, expires_at = ? WHERE id = ?').run(t, t + SESSION_TTL_MS, id);
    db.prepare('UPDATE users SET last_seen_at = ? WHERE id = ?').run(t, row.id);
  }
  return {
    renewed,
    sessionId: id,
    via: row.via,
    createdAt: row.session_created,
    user: rowToUser(row),
  };
}

export function rowToUser(row) {
  return {
    id: row.id,
    email: row.email,
    role: row.role,
    profile: JSON.parse(row.profile || '{}'),
    createdAt: row.created_at,
    hasPassword: Boolean(row.password_hash),
    schoolEmail: row.school_email ?? null,
    identityLevel: row.school_email || isSchoolEmail(row.email) ? 'school_email' : 'email',
  };
}

export function deleteSession({ db }, sessionId) {
  db.prepare('DELETE FROM sessions WHERE id = ?').run(sessionId);
}

export function listSessions({ db }, userId, currentId) {
  return db.prepare('SELECT * FROM sessions WHERE user_id = ? ORDER BY last_seen_at DESC').all(userId).map((s) => ({
    id: s.id,
    label: deviceLabel(s.user_agent),
    createdAt: s.created_at,
    lastSeenAt: s.last_seen_at,
    current: s.id === currentId,
  }));
}

export function revokeSession({ db }, userId, id) {
  return db.prepare('DELETE FROM sessions WHERE id = ? AND user_id = ?').run(id, userId).changes > 0;
}

export function deleteUser(ctx, userId) {
  const { db } = ctx;
  db.exec('BEGIN IMMEDIATE');
  try {
    eraseBadgesOf(ctx, userId); // every token the person held stops verifying; the log row names no one
    db.prepare('DELETE FROM users WHERE id = ?').run(userId); // sessions, badges, links and sync items cascade
    note(ctx, 'account', { user: userId });
    db.exec('COMMIT');
  } catch (err) { db.exec('ROLLBACK'); throw err; }
}

export function deviceLabel(ua = '') {
  const browser = /Edg\//.test(ua) ? 'Edge' : /OPR\//.test(ua) ? 'Opera' : /Firefox\//.test(ua) ? 'Firefox'
    : /Chrome\//.test(ua) ? 'Chrome' : /Safari\//.test(ua) ? 'Safari' : 'Browser';
  const os = /Android/.test(ua) ? 'Android' : /iPhone|iPad/.test(ua) ? 'iOS' : /Windows/.test(ua) ? 'Windows'
    : /Mac OS X/.test(ua) ? 'macOS' : /Linux/.test(ua) ? 'Linux' : 'device';
  return `${browser} on ${os}`;
}
