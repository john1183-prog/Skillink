import {
  CODE_TTL_MS, RESEND_AFTER_MS, SESSION_TTL_MS, STAFF_SESSION_TTL_MS, checkCode, checkStaffCode, cooldownLeft, createSession,
  deleteSession, deleteUser, dropCode, dropStaffCode, findOrCreateUser, getSession, hashPassword, issueCode, issueStaffCode,
  listSessions, needsRehash, normalizeEmail, passwordProblem, revokeSession, rowToUser, staffCooldownLeft, verifyPassword,
} from './lib/auth.js';
import { audit } from './lib/audit.js';
import { staffSession } from './lib/guards.js';
import { contentReport, decide, importCsv, listItems, reviewNext, sentBackCsv } from './content/items.js';
import { practicePack, publicCatalog } from './content/practice.js';
import { loadContent } from './content/load.js';
import { reportQuestion } from './exam/report.js';
import { attemptResult, eligibility, getAttempt, getExtraTime, listAttempts, openContest, replyToHold, saveAnswers, setExtraTime, startAttempt, submitAttempt } from './exam/engine.js';
import { POLICY } from './exam/policy.js';
import { badgeOf, passportOf, revokeBadge, statusList as statusListOf } from './credentials/badges.js';
import { keysDocument } from './credentials/keys.js';
import { createShare, listShares, revokeShare } from './credentials/shares.js';
import { blockEmployer, getVisibility, listViews, putVisibility, unblockEmployer } from './credentials/visibility.js';
import { listQueue, decideQueue } from './staff/queue.js';
import { decideEmployer, listEmployers } from './staff/employers.js';
import { createJob, expireJob, listEmployerJobs, listJobs, patchJob } from './staff/jobs.js';
import { note } from './lib/ledger.js';
import { listOpenJobs } from './opportunities.js';
import { auditCsv, listAudit } from './staff/audit-view.js';
import { createReport } from './reports.js';
import { createCheck, listChecks } from './checks.js';
import { createInvite, decideInvite, listInvites } from './invites.js';
import { addShortlist, approvedEmployer, getCandidate, listShortlist, removeShortlist, searchCandidates } from './candidates.js';
import { createEmployer, employerBrief, getEmployer, patchEmployer } from './employers.js';
import { exportMe } from './lib/export.js';
import { logError } from './lib/log.js';
import { APP_EVENTS, countEvent } from './events.js';
import { dropSchoolCode, issueSchoolCode, removeSchoolEmail, schoolCooldownLeft, verifySchoolCode } from './school.js';
import { isSchoolEmail } from '../web/js/shared/school.js';
import { HttpError, clientIp, cookieHeader, parseCookies, readJson, readText, sameSiteWrite, sendJson } from './lib/http.js';

export const COOKIE = 'skillink_sid';
const MIN = 60 * 1000;
const HOUR = 60 * MIN;
const LEVELS = ['', '100L', '200L', '300L', '400L', '500L', 'Graduate', 'Other'];
// Each type answers with only its own fields, or null: nothing else a phone sends is stored.
const SYNC_TYPES = {
  practice_result: (p) => (typeof p.examId === 'string' && p.examId.length <= 64
    && Number.isInteger(p.score) && p.score >= 0 && p.score <= 1000
    && Number.isInteger(p.total) && p.total >= 1 && p.total <= 1000 ? { examId: p.examId, score: p.score, total: p.total } : null),
};
const SYNC_KEPT = 10_000; // the newest results kept per person

const STAFF = new Set(['reviewer', 'admin']);
const NEVER_SLOWED = new Set(['/api/v1/auth/logout', '/api/v1/attempts/:id/answers', '/api/v1/attempts/:id/submit']);
const publicUser = (u) => ({ id: u.id, email: u.email, role: u.role, profile: u.profile, createdAt: u.createdAt, hasPassword: Boolean(u.hasPassword), schoolEmail: u.schoolEmail ?? null, identityLevel: u.identityLevel });
const PASSWORD_MESSAGES = {
  too_short: 'Use at least 15 characters. A few ordinary words strung together work well.',
  too_long: 'That password is too long. Use 128 characters or fewer.',
  too_common: 'That password is too easy to guess. Try something longer or less common.',
  same_as_email: "Your password can't be your email.",
};
const FRESH_CODE_MS = 15 * 60 * 1000;
// The two public documents (keys and status list) may be read by other sites and by caches, for five minutes.
const PUBLIC_DOC = { 'Cache-Control': 'public, max-age=300', 'Access-Control-Allow-Origin': '*', 'Cross-Origin-Resource-Policy': 'cross-origin' };
const compile = (path) => {
  const keys = [];
  const src = path.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/:([A-Za-z]+)/g, (_, k) => { keys.push(k); return '([^/]+)'; });
  return { re: new RegExp('^' + src + '$'), keys };
};

export function createApi({ ctx, config, mailer, limiter }) {
  const secure = config.secureCookies;
  const help = config.supportEmail ? `\n\nNeed help? Write to ${config.supportEmail}.` : '';
  const sessionCookie = (token) => cookieHeader(COOKIE, token, { maxAge: SESSION_TTL_MS / 1000, secure });
  const staffCookie = (token) => cookieHeader(COOKIE, token, { maxAge: STAFF_SESSION_TTL_MS / 1000, secure });
  const clearCookie = () => cookieHeader(COOKIE, '', { maxAge: 0, secure });
  const need = (c) => {
    if (!c.session) throw new HttpError(401, 'unauthorized', 'Sign in first.');
    return c.session;
  };

  const needRole = (c, ...roles) => {
    const session = need(c);
    if (!roles.includes(session.user.role)) throw new HttpError(403, 'forbidden_role', 'This is not available to your kind of account.');
    return session;
  };

  const approved = (session) => approvedEmployer(ctx.db, needRole({ session }, 'recruiter').user);
  const handlers = {
    // Reads the database, so a monitor hears about a lost or broken file, not only a dead process.
    health: ({ res }) => { ctx.db.prepare('SELECT COUNT(*) FROM schema_migrations').get(); sendJson(res, 200, { ok: true }); },

    async authRequest({ req, res }) {
      const body = await readJson(req, 4096);
      const email = normalizeEmail(body.email);
      if (!email) throw new HttpError(400, 'invalid_email', 'That email does not look right.');
      const ip = clientIp(req, config);
      if (!limiter.allow(`req:ip:${ip}`, config.limits.ipRequestsPerHour, HOUR)) {
        throw new HttpError(429, 'rate_limited', 'Too many requests. Try again later.');
      }
      // A double tap hits the cooldown first, so it never uses up the hourly allowance.
      const wait = cooldownLeft(ctx, email);
      if (wait) throw new HttpError(429, 'cooldown', `Wait ${wait} seconds before asking again.`, { retryAfter: wait });
      if (!limiter.allow(`req:email:${email}`, 5, HOUR)) {
        throw new HttpError(429, 'rate_limited', 'Too many codes requested for this email. Try again in an hour.');
      }
      const issued = issueCode(ctx, email, body.door === 'recruiter' ? 'recruiter' : 'student');
      try {
        await mailer.send({
          to: email,
          subject: `Your Skillink code: ${issued.code}`,
          text: `Your Skillink sign-in code is ${issued.code}.\n\nIt expires in 10 minutes. If you did not ask for it, you can ignore this email.${help}`,
        });
      } catch (err) {
        dropCode(ctx, email);
        logError('mail', err);
        throw new HttpError(502, 'mail_failed', 'We could not send the email. Try again in a moment.');
      }
      // The same answer whether or not the address already has an account.
      sendJson(res, 200, { ok: true, expiresInSeconds: CODE_TTL_MS / 1000, resendInSeconds: RESEND_AFTER_MS / 1000 });
    },

    async authVerify({ req, res }) {
      const body = await readJson(req, 4096);
      const email = normalizeEmail(body.email);
      const code = typeof body.code === 'string' ? body.code.trim() : '';
      if (!email || !/^\d{6}$/.test(code)) throw new HttpError(400, 'invalid_code', 'Enter the 6-digit code.');
      if (!limiter.allow(`verify:ip:${clientIp(req, config)}`, config.limits.ipVerifyPer10Min, 10 * MIN)) {
        throw new HttpError(429, 'rate_limited', 'Too many tries. Wait a few minutes.');
      }
      const result = checkCode(ctx, email, code);
      if (!result.ok) {
        if (result.reason === 'invalid') {
          throw new HttpError(400, 'invalid_code', 'That code is not right.', { attemptsLeft: result.attemptsLeft });
        }
        throw new HttpError(410, 'expired', 'That code has expired. Ask for a new one.');
      }
      const known = ctx.db.prepare('SELECT role FROM users WHERE email = ?').get(email);
      // Staff sign in at their own door, and a public door answers them like any wrong code.
      if (known && STAFF.has(known.role)) throw new HttpError(400, 'invalid_code', 'That code is not right.');
      const { user, isNew } = findOrCreateUser(ctx, email, result.door === 'recruiter' ? 'recruiter' : 'candidate');
      if (isNew) countEvent(ctx, 'signup', req.headers['user-agent']);
      const { token } = createSession(ctx, user.id, req.headers['user-agent']);
      sendJson(res, 200, { ok: true, isNew, user: publicUser(rowToUser(user)) }, { 'Set-Cookie': sessionCookie(token) });
    },

    async login({ req, res }) {
      const body = await readJson(req, 4096);
      const email = normalizeEmail(body.email);
      const password = typeof body.password === 'string' ? body.password : '';
      const emailKey = `login:email:${email}`;
      const ipKey = `login:ip:${clientIp(req, config)}`;
      // Only failures count, so signing in normally never uses up the allowance. Each try is counted before the
      // password is checked (which takes a while) and handed back if it was right, so a burst cannot slip past.
      const tooMany = () => new HttpError(429, 'too_many_attempts', 'Too many wrong tries. Try again in a few minutes, or sign in with an emailed code.');
      if (!limiter.take(ipKey, config.limits.ipLoginFailuresPer15Min, 15 * MIN)) throw tooMany();
      if (email && !limiter.take(emailKey, 10, 15 * MIN)) { limiter.give(ipKey); throw tooMany(); }
      const row = email ? ctx.db.prepare('SELECT * FROM users WHERE email = ?').get(email) : null;
      const usable = password.length > 0 && password.length <= 128;
      const ok = usable && (await verifyPassword(row && row.password_hash, password, ctx.scrypt)) && Boolean(row) && !STAFF.has(row.role);
      if (!ok) throw new HttpError(401, 'invalid_credentials', 'Email or password is not right.');
      limiter.give(ipKey);
      limiter.reset(emailKey);
      if (needsRehash(row.password_hash, ctx.scrypt)) {
        ctx.db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(await hashPassword(password, ctx.scrypt), row.id);
      }
      ctx.db.prepare('UPDATE users SET last_seen_at = ? WHERE id = ?').run(ctx.now(), row.id);
      const { token } = createSession(ctx, row.id, req.headers['user-agent'], 'password');
      sendJson(res, 200, { ok: true, isNew: false, user: publicUser(rowToUser(row)) }, { 'Set-Cookie': sessionCookie(token) });
    },

    // The hidden staff door, step one (E25): a staff password. Every failure is the same answer, whether the email is
    // unknown, belongs to an ordinary account, has no password, or the password is wrong. Only a correct staff
    // password emails a code, so the password step is what the code step checks for.
    async staffLogin({ req, res }) {
      const body = await readJson(req, 4096);
      const email = normalizeEmail(body.email);
      const password = typeof body.password === 'string' ? body.password : '';
      const emailKey = `staff:email:${email}`;
      const ipKey = `staff:ip:${clientIp(req, config)}`;
      // Stricter than the public door, and it counts unknown emails too so the lock reveals nothing.
      const tooMany = () => new HttpError(429, 'too_many_attempts', 'Too many wrong tries. Try again in a few minutes.');
      if (!limiter.take(ipKey, 20, 15 * MIN)) throw tooMany();
      if (email && !limiter.take(emailKey, 5, 15 * MIN)) { limiter.give(ipKey); throw tooMany(); }
      const row = email ? ctx.db.prepare('SELECT * FROM users WHERE email = ?').get(email) : null;
      const usable = password.length > 0 && password.length <= 128;
      const ok = usable && (await verifyPassword(row && row.password_hash, password, ctx.scrypt)) && Boolean(row) && STAFF.has(row.role);
      if (!ok) throw new HttpError(401, 'invalid_credentials', 'Email or password is not right.');
      limiter.give(ipKey);
      limiter.give(emailKey);
      const wait = staffCooldownLeft(ctx, row.id);
      if (wait) throw new HttpError(429, 'cooldown', `Wait ${wait} seconds before asking again.`, { retryAfter: wait });
      const code = issueStaffCode(ctx, row.id, email);
      try {
        await mailer.send({
          to: email,
          subject: `Your Skillink staff code: ${code}`,
          text: `Your Skillink staff sign-in code is ${code}.\n\nIt expires in 10 minutes. If you did not just enter your password, tell the team: someone else may know it.${help}`,
        });
      } catch (err) {
        dropStaffCode(ctx, row.id);
        logError('mail', err);
        throw new HttpError(502, 'mail_failed', 'We could not send the email. Try again in a moment.');
      }
      limiter.reset(emailKey);
      sendJson(res, 200, { ok: true, step: 'code' });
    },

    // Step two: the emailed code. It starts a short session marked as staff.
    async staffVerify({ req, res }) {
      const body = await readJson(req, 4096);
      const email = normalizeEmail(body.email);
      const code = typeof body.code === 'string' ? body.code.trim() : '';
      if (!limiter.allow(`staffverify:ip:${clientIp(req, config)}`, 60, 10 * MIN)) {
        throw new HttpError(429, 'rate_limited', 'Too many tries. Wait a few minutes.');
      }
      const row = email ? ctx.db.prepare('SELECT * FROM users WHERE email = ?').get(email) : null;
      const staff = row && STAFF.has(row.role) ? row : null;
      const shaped = Boolean(email) && /^\d{6}$/.test(code);
      const ok = checkStaffCode(ctx, staff && shaped ? staff.id : null, email || '', shaped ? code : '000000') && shaped && Boolean(staff);
      if (!ok) throw new HttpError(400, 'invalid_code', 'That code is not right, or it has expired. Go back and enter your password again.');
      ctx.db.prepare('UPDATE users SET last_seen_at = ? WHERE id = ?').run(ctx.now(), staff.id);
      const { token } = createSession(ctx, staff.id, req.headers['user-agent'], 'staff');
      audit(ctx, { actorId: staff.id, actorRole: staff.role, action: 'staff.sign_in', subjectType: 'user', subjectId: staff.id });
      sendJson(res, 200, { ok: true, user: publicUser(rowToUser(staff)) }, { 'Set-Cookie': staffCookie(token) });
    },

    // Sets or changes the password. Allowed without the current one only for a first password, or
    // right after proving the email with a code (which is how "forgot password" works).
    // ---- A school address (E140). ----
    async schoolRequest(c) {
      const { user } = needRole(c, 'candidate');
      const email = normalizeEmail((await readJson(c.req, 4096)).email);
      if (!email) throw new HttpError(400, 'invalid_email', 'That email does not look right.');
      if (!isSchoolEmail(email)) throw new HttpError(400, 'not_school_email', 'Use an address from your school, such as one ending in .edu.ng.');
      const wait = schoolCooldownLeft(ctx, user.id);
      if (wait) throw new HttpError(429, 'cooldown', `Wait ${wait} seconds before asking again.`, { retryAfter: wait });
      if (!limiter.allow(`req:ip:${clientIp(c.req, config)}`, config.limits.ipRequestsPerHour, HOUR)
        || !limiter.allow(`school:user:${user.id}`, 5, HOUR) || !limiter.allow(`req:email:${email}`, 5, HOUR)) {
        throw new HttpError(429, 'rate_limited', 'Too many codes requested. Try again in an hour.');
      }
      const code = issueSchoolCode(ctx, user.id, email);
      try {
        await mailer.send({ to: email, subject: `Your Skillink school code: ${code}`,
          text: `Your code to verify this school address on Skillink is ${code}.\n\nIt expires in 10 minutes. If you did not ask for it, you can ignore this email.${help}` });
      } catch (err) {
        dropSchoolCode(ctx, user.id);
        logError('mail', err);
        throw new HttpError(502, 'mail_failed', 'We could not send the email. Try again in a moment.');
      }
      sendJson(c.res, 200, { ok: true, expiresInSeconds: CODE_TTL_MS / 1000, resendInSeconds: RESEND_AFTER_MS / 1000 });
    },

    async schoolVerify(c) {
      const { user } = needRole(c, 'candidate');
      const body = await readJson(c.req, 4096);
      const code = typeof body.code === 'string' ? body.code.trim() : '';
      if (!/^\d{6}$/.test(code)) throw new HttpError(400, 'invalid_code', 'Enter the 6-digit code.');
      if (!limiter.allow(`verify:ip:${clientIp(c.req, config)}`, config.limits.ipVerifyPer10Min, 10 * MIN)) throw new HttpError(429, 'rate_limited', 'Too many tries. Wait a few minutes.');
      verifySchoolCode(ctx, user.id, code);
      sendJson(c.res, 200, { ok: true, user: publicUser(rowToUser(ctx.db.prepare('SELECT * FROM users WHERE id = ?').get(user.id))) });
    },

    schoolRemove(c) {
      const { user } = needRole(c, 'candidate');
      removeSchoolEmail(ctx, user.id);
      sendJson(c.res, 200, { ok: true, user: publicUser(rowToUser(ctx.db.prepare('SELECT * FROM users WHERE id = ?').get(user.id))) });
    },

    async eventCount({ req, res }) {
      const { name } = await readJson(req, 512);
      if (!APP_EVENTS.includes(name)) throw new HttpError(400, 'bad_event', 'That is not something we count.');
      if (!limiter.allow(`events:ip:${clientIp(req, config)}`, 600, 10 * MIN)) throw new HttpError(429, 'rate_limited', 'Too many requests.');
      countEvent(ctx, name, req.headers['user-agent']);
      res.writeHead(204, { 'Cache-Control': 'no-store' }).end();
    },

    async setPassword(c) {
      const { user, sessionId, via, createdAt } = need(c);
      const body = await readJson(c.req, 16_384);
      const problem = passwordProblem(body.password, user.email);
      if (problem) throw new HttpError(400, 'weak_password', PASSWORD_MESSAGES[problem], { reason: problem });
      const row = ctx.db.prepare('SELECT password_hash FROM users WHERE id = ?').get(user.id);
      const hadPassword = Boolean(row && row.password_hash);
      const freshCode = via === 'code' && ctx.now() - createdAt < FRESH_CODE_MS;
      if (hadPassword && !freshCode) {
        const key = `pwchange:${user.id}`;
        if (!limiter.take(key, 10, 15 * MIN)) throw new HttpError(429, 'too_many_attempts', 'Too many wrong tries. Try again in a few minutes.');
        const current = typeof body.currentPassword === 'string' ? body.currentPassword : '';
        if (!current || current.length > 128 || !(await verifyPassword(row.password_hash, current, ctx.scrypt))) {
          throw new HttpError(403, 'wrong_current_password', 'Your current password is not right.');
        }
        limiter.reset(key);
      }
      const hash = await hashPassword(body.password, ctx.scrypt);
      // A restored backup must not bring the old password back (backups.md).
      if (hadPassword) note(ctx, 'password', { user: user.id });
      ctx.db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(hash, user.id);
      // Changing a password signs every other device out.
      if (hadPassword) ctx.db.prepare('DELETE FROM sessions WHERE user_id = ? AND id != ?').run(user.id, sessionId);
      sendJson(c.res, 200, { ok: true, user: publicUser({ ...user, hasPassword: true }) });
    },

    logout({ res, session }) {
      if (session) deleteSession(ctx, session.sessionId);
      sendJson(res, 200, { ok: true }, { 'Set-Cookie': clearCookie() });
    },

    // A guest is a normal answer, not an error, so the app can check quietly on every start.
    me: (c) => sendJson(c.res, 200, { user: c.session ? publicUser(c.session.user) : null, ...(c.session && c.session.user.role === 'recruiter' ? { employer: employerBrief(ctx.db, c.session.user.id) } : {}) }),

    async patchMe(c) {
      const { user } = need(c);
      const body = await readJson(c.req, 16_384);
      const input = body.profile;
      if (!input || typeof input !== 'object' || Array.isArray(input)) throw new HttpError(400, 'bad_profile', 'Send a profile object.');
      const next = { ...user.profile };
      for (const key of ['name', 'institution']) {
        if (key in input) {
          if (typeof input[key] !== 'string' || input[key].trim().length > 100) throw new HttpError(400, 'bad_profile', `${key} is too long.`);
          next[key] = input[key].trim();
        }
      }
      if ('level' in input) {
        if (!LEVELS.includes(input.level)) throw new HttpError(400, 'bad_profile', 'Unknown level.');
        next.level = input.level;
      }
      ctx.db.prepare('UPDATE users SET profile = ? WHERE id = ?').run(JSON.stringify(next), user.id);
      sendJson(c.res, 200, { user: publicUser({ ...user, profile: next }) });
    },

    deleteMe(c) {
      deleteUser(ctx, need(c).user.id);
      sendJson(c.res, 200, { ok: true }, { 'Set-Cookie': clearCookie() });
    },

    sessions(c) {
      const { user, sessionId } = need(c);
      sendJson(c.res, 200, { sessions: listSessions(ctx, user.id, sessionId) });
    },

    revoke(c) {
      const { user, sessionId } = need(c);
      if (!revokeSession(ctx, user.id, c.params.id)) throw new HttpError(404, 'not_found', 'No such session.');
      sendJson(c.res, 200, { ok: true }, c.params.id === sessionId ? { 'Set-Cookie': clearCookie() } : {});
    },

    // Uploads things done on a device (for example practice results). Retrying is safe: ids are unique.
    async sync(c) {
      const { user } = needRole(c, 'candidate');
      const body = await readJson(c.req, 65_536);
      if (!Array.isArray(body.items) || body.items.length > 100) throw new HttpError(400, 'bad_items', 'Send up to 100 items.');
      const accepted = [];
      const rejected = [];
      const insert = ctx.db.prepare(
        'INSERT OR IGNORE INTO sync_items (user_id, id, type, payload, client_at, received_at) VALUES (?, ?, ?, ?, ?, ?)',
      );
      const t = ctx.now();
      ctx.db.exec('BEGIN');
      try {
        for (const item of body.items) {
          const payload = item && typeof item.id === 'string' && item.id.length > 0 && item.id.length <= 64
            && Object.hasOwn(SYNC_TYPES, item.type) && item.payload && typeof item.payload === 'object' && !Array.isArray(item.payload)
            && Number.isFinite(item.at) ? SYNC_TYPES[item.type](item.payload) : null;
          if (!payload) {
            if (item && typeof item.id === 'string') rejected.push(item.id);
            continue;
          }
          insert.run(user.id, item.id, item.type, JSON.stringify(payload), Math.trunc(item.at), t);
          accepted.push(item.id);
        }
        ctx.db.prepare('DELETE FROM sync_items WHERE user_id = ?1 AND rowid IN (SELECT rowid FROM sync_items WHERE user_id = ?1 ORDER BY received_at DESC, rowid DESC LIMIT -1 OFFSET ?2)').run(user.id, SYNC_KEPT);
        ctx.db.exec('COMMIT');
      } catch (err) {
        ctx.db.exec('ROLLBACK');
        throw err;
      }
      sendJson(c.res, 200, { accepted, rejected });
    },


    // ---- Content (chat 4). Public: the catalogue and the practice bank. Staff: import, review, lists, reports. ----
    contentCatalog: ({ res }) => sendJson(res, 200, publicCatalog()),

    contentPractice({ res, params }) {
      if (!loadContent().skills.some((s) => s.id === params.skillId)) throw new HttpError(404, 'unknown_skill', 'There is no such skill.');
      sendJson(res, 200, practicePack(ctx, params.skillId));
    },

    async staffImport({ req, res, url, session }) {
      const { user } = staffSession(session);
      if (!limiter.allow(`import:user:${user.id}`, 60, HOUR)) throw new HttpError(429, 'rate_limited', 'Too many imports. Try again in a little while.');
      const result = importCsv(ctx, { text: await readText(req, 1_000_000), author: user, dry: url.searchParams.get('dry') === '1' });
      if (!result.ok) return sendJson(res, 422, { error: { code: 'row_errors', message: `${result.errors.length}${result.moreErrors ? '+' : ''} problem${result.errors.length === 1 ? '' : 's'} found. Nothing was imported. Fix the rows and paste the whole sheet again.`, errors: result.errors, checked: result.checked } });
      sendJson(res, 200, { imported: result.imported, checked: result.checked, valid: result.valid, ids: result.ids, errors: [] });
    },

    staffReviewNext({ res, url, session }) {
      const { user } = staffSession(session);
      const skillId = url.searchParams.get('skillId') || undefined;
      if (skillId && !loadContent().skills.some((s) => s.id === skillId)) throw new HttpError(400, 'unknown_skill', 'There is no such skill.');
      sendJson(res, 200, reviewNext(ctx, user, skillId));
    },

    async staffReviewDecide({ req, res, params, session }) {
      const { user } = staffSession(session);
      const body = await readJson(req, 16_384);
      sendJson(res, 200, { item: decide(ctx, { itemId: params.itemId, reviewer: user, decision: body.decision, bank: body.bank, note: body.note }) });
    },

    staffItems({ res, url, session }) {
      staffSession(session);
      const q = url.searchParams;
      sendJson(res, 200, listItems(ctx, { state: q.get('state') || undefined, skillId: q.get('skillId') || undefined, bank: q.get('bank') || undefined, limit: q.get('limit') || 20, cursor: q.get('cursor') || undefined }));
    },

    staffItemsMine({ res, session }) {
      const { user } = staffSession(session);
      const csv = sentBackCsv(ctx, user.id);
      res.writeHead(200, { 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': 'attachment; filename="sent-back.csv"', 'Cache-Control': 'no-store' });
      res.end(csv);
    },

    staffContentReport({ res, session }) {
      staffSession(session);
      sendJson(res, 200, contentReport(ctx));
    },

    // ---- Exams (chat 5). Candidates only; every record is looked up by owner, so someone else's id is not_found. ----
    examEligibility({ res, params, session }) {
      const { user } = needRole({ session }, 'candidate');
      sendJson(res, 200, eligibility(ctx, user, params.skillId));
    },

    async attemptStart({ req, res, session }) {
      const { user } = needRole({ session }, 'candidate');
      const body = await readJson(req, 4096);
      if (!limiter.allow(`exam:start:user:${user.id}`, POLICY.startsPerUserPerHour, HOUR) || !limiter.allow(`exam:start:ip:${clientIp(req, config)}`, POLICY.startsPerIpPerHour, HOUR)) {
        throw new HttpError(429, 'rate_limited', 'Too many exam starts. Try again in a little while.');
      }
      const attempt = startAttempt(ctx, user, typeof body.skillId === 'string' ? body.skillId : '');
      countEvent(ctx, 'exam_start', req.headers['user-agent']);
      sendJson(res, 201, { attempt });
    },

    attemptList({ res, url, session }) {
      const { user } = needRole({ session }, 'candidate');
      sendJson(res, 200, listAttempts(ctx, user, { skillId: url.searchParams.get('skillId') || undefined, limit: url.searchParams.get('limit') || 20, cursor: url.searchParams.get('cursor') || undefined }));
    },

    attemptGet({ res, params, session }) {
      const { user } = needRole({ session }, 'candidate');
      sendJson(res, 200, getAttempt(ctx, user, params.id));
    },

    async attemptAnswers({ req, res, params, session }) {
      const { user } = needRole({ session }, 'candidate');
      const body = await readJson(req, 65_536);
      if (!limiter.allow(`exam:answers:user:${user.id}`, POLICY.answerRequestsPer10Min, 10 * MIN)) throw new HttpError(429, 'rate_limited', 'Too many saves at once. Your answers are kept on this phone and will upload again.');
      sendJson(res, 200, saveAnswers(ctx, user, params.id, body));
    },

    attemptSubmit({ req, res, params, session }) {
      const { user } = needRole({ session }, 'candidate');
      const result = submitAttempt(ctx, user, params.id);
      countEvent(ctx, 'exam_submit', req.headers['user-agent']);
      sendJson(res, 200, result);
    },

    attemptResult({ res, params, session }) {
      const { user } = needRole({ session }, 'candidate');
      sendJson(res, 200, attemptResult(ctx, user, params.id));
    },

    async attemptContest({ req, res, params, session }) {
      const { user } = needRole({ session }, 'candidate');
      const body = await readJson(req, 16_384);
      sendJson(res, 201, openContest(ctx, user, params.id, body.note));
    },

    async attemptReport({ req, res, params, session }) {
      const { user } = needRole({ session }, 'candidate');
      const body = await readJson(req, 4096);
      const out = reportQuestion(ctx, user, params.id, body);
      sendJson(res, out.repeat ? 200 : 201, { ok: true });
    },

    async attemptHoldReply({ req, res, params, session }) {
      const { user } = needRole({ session }, 'candidate');
      const body = await readJson(req, 16_384);
      sendJson(res, 200, replyToHold(ctx, user, params.id, body.note));
    },

    extraTimeGet({ res, session }) {
      sendJson(res, 200, getExtraTime(ctx, needRole({ session }, 'candidate').user));
    },

    async extraTimePut({ req, res, session }) {
      const { user } = needRole({ session }, 'candidate');
      const body = await readJson(req, 4096);
      sendJson(res, 200, setExtraTime(ctx, user, body.percent));
    },

    // ---- Credentials (chat 8)
    passportGet: ({ res, session }) => sendJson(res, 200, passportOf(ctx, needRole({ session }, 'candidate').user)),
    badgeGet: ({ res, params, session }) => sendJson(res, 200, badgeOf(ctx, needRole({ session }, 'candidate').user, params.id)),
    async shareCreate({ req, res, session }) {
      const { user } = needRole({ session }, 'candidate');
      sendJson(res, 201, createShare(ctx, user, await readJson(req, 4096), config.publicUrl));
    },
    shareList: ({ res, session }) => sendJson(res, 200, listShares(ctx, needRole({ session }, 'candidate').user)),
    shareRevoke: ({ res, params, session }) => sendJson(res, 200, revokeShare(ctx, needRole({ session }, 'candidate').user, params.id)),
    visibilityGet: ({ res, session }) => sendJson(res, 200, getVisibility(ctx, needRole({ session }, 'candidate').user)),
    async visibilityPut({ req, res, session }) {
      const { user } = needRole({ session }, 'candidate');
      sendJson(res, 200, putVisibility(ctx, user, await readJson(req, 8192)));
    },
    viewsList: ({ res, session }) => sendJson(res, 200, listViews(ctx, needRole({ session }, 'candidate').user)),
    async blockCreate({ req, res, session }) {
      const { user } = needRole({ session }, 'candidate');
      sendJson(res, 200, blockEmployer(ctx, user, (await readJson(req, 1024)).employerId));
    },
    blockDelete: ({ res, params, session }) => sendJson(res, 200, unblockEmployer(ctx, needRole({ session }, 'candidate').user, params.employerId)),
    statusListGet({ res }) {
      const l = statusListOf(ctx);
      sendJson(res, 200, { statusList: l.token, expiresAt: l.expiresAt }, PUBLIC_DOC);
    },
    keysGet: ({ res }) => sendJson(res, 200, keysDocument(ctx), PUBLIC_DOC),
    jobsList: ({ res, url }) => sendJson(res, 200, listOpenJobs(ctx, Object.fromEntries(url.searchParams))),
    employerJobsList: ({ res, session }) => sendJson(res, 200, listEmployerJobs(ctx, approved(session))),
    async employerJobCreate({ req, res, session }) {
      const employer = approved(session);
      sendJson(res, 201, createJob(ctx, session.user, await readJson(req, 4096), employer));
    },
    async employerJobPatch({ req, res, params, session }) {
      const employer = approved(session);
      sendJson(res, 200, patchJob(ctx, session.user, params.id, await readJson(req, 4096), employer));
    },
    employerJobExpire: ({ res, params, session }) => { const employer = approved(session); sendJson(res, 200, expireJob(ctx, session.user, params.id, employer)); },

    // ---- Staff tools (chat 10). Every one needs a session started at the staff door; administrators only where the contract says so. ----
    staffQueue({ res, url, session }) {
      const { user } = staffSession(session);
      const q = url.searchParams;
      sendJson(res, 200, listQueue(ctx, user, { kind: q.get('kind') || undefined, state: q.get('state') || undefined, cursor: q.get('cursor') || undefined, limit: q.get('limit') || undefined }));
    },
    async staffQueueDecide({ req, res, params, session }) {
      const { user } = staffSession(session);
      sendJson(res, 200, await decideQueue(ctx, user, params.kind, params.id, await readJson(req, 4096), mailer));
    },
    async staffBadgeRevoke({ req, res, params, session }) {
      const { user } = staffSession(session, 'admin');
      sendJson(res, 200, revokeBadge(ctx, { badgeId: params.id, actor: user, reason: (await readJson(req, 4096)).reason }));
    },
    staffEmployers({ res, url, session }) {
      const { user } = staffSession(session, 'admin');
      const q = url.searchParams;
      sendJson(res, 200, listEmployers(ctx, user, { state: q.get('state') || undefined, cursor: q.get('cursor') || undefined, limit: q.get('limit') || undefined }));
    },
    async staffEmployerDecide({ req, res, params, session }) {
      const { user } = staffSession(session, 'admin');
      sendJson(res, 200, await decideEmployer(ctx, user, params.id, await readJson(req, 4096), mailer));
    },
    staffJobsList({ res, url, session }) {
      staffSession(session, 'admin');
      sendJson(res, 200, listJobs(ctx, { state: url.searchParams.get('state') || 'all' }));
    },
    async staffJobCreate({ req, res, session }) {
      const { user } = staffSession(session, 'admin');
      sendJson(res, 201, createJob(ctx, user, await readJson(req, 8192)));
    },
    async staffJobPatch({ req, res, params, session }) {
      const { user } = staffSession(session, 'admin');
      sendJson(res, 200, patchJob(ctx, user, params.id, await readJson(req, 8192)));
    },
    staffJobExpire({ res, params, session }) {
      const { user } = staffSession(session, 'admin');
      sendJson(res, 200, expireJob(ctx, user, params.id));
    },
    staffAudit({ res, url, session }) {
      const { user } = staffSession(session, 'admin');
      sendJson(res, 200, listAudit(ctx, user, Object.fromEntries(url.searchParams)));
    },
    staffAuditCsv({ res, url, session }) {
      const { user } = staffSession(session, 'admin');
      res.writeHead(200, { 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': 'attachment; filename="skillink-audit.csv"', 'Cache-Control': 'no-store' });
      res.end(auditCsv(ctx, user, Object.fromEntries(url.searchParams)));
    },

    // ---- Reports and my data (chat 10). ----
    async reportCreate({ req, res, session }) {
      const { user } = needRole({ session }, 'candidate');
      const out = createReport(ctx, user, await readJson(req, 4096));
      sendJson(res, out.repeat ? 200 : 201, out);
    },
    meExport({ res, session }) {
      const { user } = need({ session });
      if (!limiter.allow(`export:user:${user.id}`, 5, 24 * HOUR)) throw new HttpError(429, 'too_many_exports', 'You can download your data five times a day. Try again tomorrow.');
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Content-Disposition': 'attachment; filename="skillink-my-data.json"', 'Cache-Control': 'no-store' });
      res.end(JSON.stringify(exportMe(ctx, user), null, 2));
    },

    // ---- An approved recruiter's search, one profile and shortlist (chat 11). Anyone else is told employer_not_approved. ----
    candidatesSearch: ({ res, session, url }) => sendJson(res, 200, searchCandidates(ctx, approved(session), Object.fromEntries(url.searchParams), limiter)),
    candidatesGet: ({ res, session, params }) => sendJson(res, 200, getCandidate(ctx, approved(session), params.handle, limiter)),
    shortlistList: ({ res, session }) => sendJson(res, 200, listShortlist(ctx, approved(session))),
    shortlistAdd: ({ res, session, params }) => sendJson(res, 200, addShortlist(ctx, approved(session), params.handle, limiter)),
    shortlistRemove: ({ res, session, params }) => sendJson(res, 200, removeShortlist(ctx, approved(session), params.handle)),
    invitesCreate: async ({ req, res, session, params }) => sendJson(res, 201, await createInvite(ctx, approved(session), params.handle, await readJson(req, 4096), limiter, mailer)),
    invitesList: ({ res, session, url }) => sendJson(res, 200, listInvites(ctx, needRole({ session }, 'candidate').user, Object.fromEntries(url.searchParams))),
    invitesDecline: ({ res, session, params }) => sendJson(res, 200, decideInvite(ctx, needRole({ session }, 'candidate').user, params.id, 'declined')),
    invitesBlock: ({ res, session, params }) => sendJson(res, 200, decideInvite(ctx, needRole({ session }, 'candidate').user, params.id, 'blocked')),
    async checksCreate({ req, res, session }) {
      const { user } = needRole({ session }, 'recruiter');
      sendJson(res, 200, createCheck(ctx, user, await readJson(req, 4096), limiter));
    },
    checksList: ({ res, session, url }) => sendJson(res, 200, listChecks(ctx, needRole({ session }, 'recruiter').user, Object.fromEntries(url.searchParams))),
    // ---- The recruiter's own employer record (chat 11). No id in the path: a recruiter reaches only their own. ----
    employerGet: ({ res, session }) => sendJson(res, 200, getEmployer(ctx, needRole({ session }, 'recruiter').user)),
    async employerCreate({ req, res, session }) {
      const { user } = needRole({ session }, 'recruiter');
      sendJson(res, 201, createEmployer(ctx, user, await readJson(req, 4096), limiter));
    },
    async employerPatch({ req, res, session }) {
      const { user } = needRole({ session }, 'recruiter');
      sendJson(res, 200, patchEmployer(ctx, user, await readJson(req, 4096), limiter));
    },

    inbox: ({ res }) => sendJson(res, 200, { emails: mailer.inbox }),
  };

  const table = [
    ['GET', '/api/health', handlers.health],
    ['POST', '/api/v1/events', handlers.eventCount],
    ['POST', '/api/v1/auth/request', handlers.authRequest],
    ['POST', '/api/v1/auth/verify', handlers.authVerify],
    ['POST', '/api/v1/auth/login', handlers.login],
    ['POST', '/api/v1/auth/logout', handlers.logout],
    ['POST', '/api/v1/staff/login', handlers.staffLogin],
    ['POST', '/api/v1/staff/verify', handlers.staffVerify],
    ['GET', '/api/v1/me', handlers.me],
    ['PATCH', '/api/v1/me', handlers.patchMe],
    ['POST', '/api/v1/me/password', handlers.setPassword],
    ['DELETE', '/api/v1/me', handlers.deleteMe],
    ['GET', '/api/v1/sessions', handlers.sessions],
    ['DELETE', '/api/v1/sessions/:id', handlers.revoke],
    ['POST', '/api/v1/sync', handlers.sync],
    ['GET', '/api/v1/content/catalog', handlers.contentCatalog],
    ['GET', '/api/v1/content/practice/:skillId', handlers.contentPractice],
    ['POST', '/api/v1/staff/import', handlers.staffImport],
    ['GET', '/api/v1/staff/review/next', handlers.staffReviewNext],
    ['POST', '/api/v1/staff/review/:itemId', handlers.staffReviewDecide],
    ['GET', '/api/v1/staff/items', handlers.staffItems],
    ['GET', '/api/v1/staff/items/mine.csv', handlers.staffItemsMine],
    ['GET', '/api/v1/staff/content/report', handlers.staffContentReport],
    ['GET', '/api/v1/staff/queue', handlers.staffQueue],
    ['POST', '/api/v1/staff/queue/:kind/:id/decide', handlers.staffQueueDecide],
    ['POST', '/api/v1/staff/badges/:id/revoke', handlers.staffBadgeRevoke],
    ['GET', '/api/v1/staff/employers', handlers.staffEmployers],
    ['POST', '/api/v1/staff/employers/:id/decide', handlers.staffEmployerDecide],
    ['GET', '/api/v1/staff/jobs', handlers.staffJobsList],
    ['POST', '/api/v1/staff/jobs', handlers.staffJobCreate],
    ['PATCH', '/api/v1/staff/jobs/:id', handlers.staffJobPatch],
    ['POST', '/api/v1/staff/jobs/:id/expire', handlers.staffJobExpire],
    ['GET', '/api/v1/staff/audit', handlers.staffAudit],
    ['GET', '/api/v1/staff/audit.csv', handlers.staffAuditCsv],
    ['POST', '/api/v1/reports', handlers.reportCreate],
    ['GET', '/api/v1/jobs', handlers.jobsList],
    ['GET', '/api/v1/employer/jobs', handlers.employerJobsList],
    ['POST', '/api/v1/employer/jobs', handlers.employerJobCreate],
    ['PATCH', '/api/v1/employer/jobs/:id', handlers.employerJobPatch],
    ['POST', '/api/v1/employer/jobs/:id/expire', handlers.employerJobExpire],
    ['GET', '/api/v1/me/export', handlers.meExport],
    ['POST', '/api/v1/me/school-email', handlers.schoolRequest],
    ['POST', '/api/v1/me/school-email/verify', handlers.schoolVerify],
    ['DELETE', '/api/v1/me/school-email', handlers.schoolRemove],
    ['GET', '/api/v1/skills/:skillId/eligibility', handlers.examEligibility],
    ['POST', '/api/v1/attempts', handlers.attemptStart],
    ['GET', '/api/v1/attempts', handlers.attemptList],
    ['GET', '/api/v1/attempts/:id', handlers.attemptGet],
    ['PUT', '/api/v1/attempts/:id/answers', handlers.attemptAnswers],
    ['POST', '/api/v1/attempts/:id/submit', handlers.attemptSubmit],
    ['GET', '/api/v1/attempts/:id/result', handlers.attemptResult],
    ['POST', '/api/v1/attempts/:id/contest', handlers.attemptContest],
    ['POST', '/api/v1/attempts/:id/hold-reply', handlers.attemptHoldReply],
    ['POST', '/api/v1/attempts/:id/report', handlers.attemptReport],
    ['GET', '/api/v1/me/extra-time', handlers.extraTimeGet],
    ['PUT', '/api/v1/me/extra-time', handlers.extraTimePut],
    ['GET', '/api/v1/passport', handlers.passportGet],
    ['GET', '/api/v1/badges/:id', handlers.badgeGet],
    ['POST', '/api/v1/shares', handlers.shareCreate],
    ['GET', '/api/v1/shares', handlers.shareList],
    ['DELETE', '/api/v1/shares/:id', handlers.shareRevoke],
    ['POST', '/api/v1/candidates/:handle/invite', handlers.invitesCreate],
    ['GET', '/api/v1/me/invites', handlers.invitesList],
    ['POST', '/api/v1/invites/:id/decline', handlers.invitesDecline],
    ['POST', '/api/v1/invites/:id/block', handlers.invitesBlock],
    ['GET', '/api/v1/candidates', handlers.candidatesSearch],
    ['GET', '/api/v1/candidates/:handle', handlers.candidatesGet],
    ['GET', '/api/v1/shortlist', handlers.shortlistList],
    ['PUT', '/api/v1/shortlist/:handle', handlers.shortlistAdd],
    ['DELETE', '/api/v1/shortlist/:handle', handlers.shortlistRemove],
    ['POST', '/api/v1/employer/checks', handlers.checksCreate],
    ['GET', '/api/v1/employer/checks', handlers.checksList],
    ['GET', '/api/v1/employer', handlers.employerGet],
    ['POST', '/api/v1/employer', handlers.employerCreate],
    ['PATCH', '/api/v1/employer', handlers.employerPatch],
    ['GET', '/api/v1/me/visibility', handlers.visibilityGet],
    ['PUT', '/api/v1/me/visibility', handlers.visibilityPut],
    ['GET', '/api/v1/me/views', handlers.viewsList],
    ['POST', '/api/v1/me/blocks', handlers.blockCreate],
    ['DELETE', '/api/v1/me/blocks/:employerId', handlers.blockDelete],
    ['GET', '/status/badges.json', handlers.statusListGet],
    ['GET', '/.well-known/skillink-keys.json', handlers.keysGet],
  ].map(([method, path, handler]) => ({ method, path, handler, ...compile(path) }));
  if (config.devInbox && !config.production) table.push({ method: 'GET', path: '/api/dev/inbox', handler: handlers.inbox, ...compile('/api/dev/inbox') });

  async function handle(req, res, url) {
    const path = url.pathname;
    const candidates = table.filter((r) => r.re.test(path));
    const route = candidates.find((r) => r.method === req.method);
    if (!candidates.length) return sendJson(res, 404, { error: { code: 'not_found', message: 'No such endpoint.' } });
    if (!route) return sendJson(res, 405, { error: { code: 'method_not_allowed', message: 'Wrong method.' } });
    try {
      if (req.method !== 'GET' && !sameSiteWrite(req)) throw new HttpError(403, 'cross_site', 'Cross-site request blocked.');
      const m = route.re.exec(path);
      const params = {};
      try {
        route.keys.forEach((k, i) => { params[k] = decodeURIComponent(m[i + 1]); });
      } catch {
        throw new HttpError(404, 'not_found', 'No such endpoint.');
      }
      const token = parseCookies(req.headers.cookie)[COOKIE];
      const session = getSession(ctx, token);
      // The server has just kept this session alive, so the browser's cookie is kept alive with it.
      if (session?.renewed) res.setHeader('Set-Cookie', sessionCookie(token));
      // No single account can fill the database by repeating a write. Saving exam answers and signing out never wait.
      if (session && req.method !== 'GET' && !NEVER_SLOWED.has(route.path)
        && !limiter.allow(`write:user:${session.user.id}`, config.limits.writesPerUserPer10Min, 10 * MIN)) {
        throw new HttpError(429, 'rate_limited', 'Too many changes at once. Wait a few minutes and try again.');
      }
      await route.handler({ req, res, url, params, session });
    } catch (err) {
      if (err instanceof HttpError) {
        return sendJson(res, err.status, { error: { code: err.code, message: err.message, ...err.extra } });
      }
      logError('api', err);
      sendJson(res, 500, { error: { code: 'server_error', message: 'Something went wrong.' } });
    }
  }
  handle.routes = table.map(({ method, path }) => ({ method, path }));
  return handle;
}
