// The endpoint contract: the single source for docs/contracts/api.md, docs/security/authz-matrix.md and the
// authorisation tests. Change an endpoint here first, then run `node scripts/gen-contracts.js`.
// `built` is true once the route exists in server/routes.js (a test keeps the two in step).
// `chat` is the chat that builds it, from section 13 of the design lock (v1.5); a re-split can move it.

export const ROLE_COLUMNS = ['guest', 'candidate', 'recruiter', 'approved', 'reviewer', 'admin'];
export const ROLE_NOTES = {
  guest: 'no session',
  candidate: 'student or graduate',
  recruiter: 'recruiter whose employer is not approved (pending, needs info, not approved, suspended)',
  approved: 'recruiter whose employer is approved',
  reviewer: 'staff who review questions and decide reports, holds and contests',
  admin: 'staff with everything a reviewer has, plus employers, revoking badges, jobs and the audit log',
};
const WHO = {
  public: ROLE_COLUMNS,
  user: ROLE_COLUMNS.slice(1),
  candidate: ['candidate'],
  recruiter: ['recruiter', 'approved'],
  approved: ['approved'],
  staff: ['reviewer', 'admin'],
  admin: ['admin'],
};
export const rolesOf = (ep) => WHO[ep.who];

export const OWNERSHIP = {
  none: 'No record is chosen by the caller.',
  self: 'Acts only on the caller\u2019s own records. No id from the caller picks the record.',
  owner: 'An id in the URL. The record must belong to the caller, otherwise the answer is `not_found`, the same as for an id that does not exist.',
  employer: 'Records belong to the caller\u2019s employer. A handle or id from another employer, or one that no longer resolves, is `not_found`.',
  staff: 'Not tied to a person\u2019s ownership. Every write is recorded in the audit log with the actor, the action and the reason.',
  'public-id': 'The id is the key: 16 random bytes, base64url, never listed and never in a search. A dead one gets the same page as one that never existed.',
};

export const CONVENTIONS = [
  'JSON in and out (`application/json; charset=utf-8`), responses are `Cache-Control: no-store`. Body caps: 4 KB for sign-in, 64 KB for sync and answers, 1 MB for the staff CSV import, 16 KB for everything else (E16).',
  'Errors: `{ "error": { "code", "message", ...extra } }`. `code` is stable snake_case; `message` is plain words that say what to do next. The status and code pairs below are the contract.',
  'Any endpoint may also return: `unauthorized` 401, `forbidden_role` 403, `employer_not_approved` 403 (approved-only endpoints, to a recruiter not yet approved; the message points to the status page), `cross_site` 403, `bad_json` 400, `unsupported_media_type` 415, `too_large` 413, `rate_limited` 429 (with `retryAfter` seconds), `not_found` 404, `server_error` 500.',
  'A record that is not the caller\u2019s is `not_found`, never `forbidden`, so an answer never confirms that someone else\u2019s id exists.',
  'Times are Unix milliseconds in UTC. The server clock decides every deadline (E11). The client shows West Africa Time.',
  'Lists take `limit` (default 20, at most 50) and an opaque `cursor`, and answer `{ items, next }` with `next: null` at the end.',
  'Anything a phone may retry is safe to repeat: answers upsert by question and sequence number, submit, decline, revoke and shortlist repeat without harm, sync ignores ids it already has, and starting an attempt while one runs returns `attempt_running` with that attempt\u2019s id.',
  'Writes need a same-site `Origin` or `Sec-Fetch-Site`, and a write that sends neither is refused (E14).',
  '`User` is `{ id, email, role, profile, createdAt, hasPassword }`. A caller sees only their own email. Nobody else\u2019s address is ever returned by any endpoint.',
  'Sign-in answers never depend on whether an email already has an account: same body, same status, same timing class.',
];

const E = (id, method, path, who, own, chat, built, req, res, errors = []) => ({ id, method, path, who, own, chat, built, req, res, errors });

export const ENDPOINTS = [
  // Platform and sign-in
  E('health', 'GET', '/api/health', 'public', 'none', 0, true, '', '200 { ok }'),
  E('auth.request', 'POST', '/api/v1/auth/request', 'public', 'none', 2, true, '{ email, door?: "student" | "recruiter" }', '200 { ok, expiresInSeconds, resendInSeconds }. Same answer for a known and an unknown email.', ['invalid_email 400', 'cooldown 429', 'mail_failed 502']),
  E('auth.verify', 'POST', '/api/v1/auth/verify', 'public', 'none', 2, true, '{ email, code }', '200 { ok, isNew, user }. Sets the session cookie. A new account takes its role from the door the code was asked at; an existing account keeps its role.', ['invalid_code 400', 'expired 410']),
  E('auth.login', 'POST', '/api/v1/auth/login', 'public', 'none', 2, true, '{ email, password }', '200 { ok, isNew: false, user }. Sets the session cookie. Staff accounts get the same `invalid_credentials` as a wrong password.', ['invalid_credentials 401', 'too_many_attempts 429']),
  E('auth.logout', 'POST', '/api/v1/auth/logout', 'public', 'none', 2, true, '', '200 { ok }. Clears the cookie. Works with or without a session.'),
  E('me.get', 'GET', '/api/v1/me', 'public', 'self', 2, true, '', '200 { user: User | null, employer?: { id, state, reason? } }. A guest is `user: null`, not an error. `employer` appears for recruiters: `{ id, state, reason? }`, or `null` before they have joined.'),
  E('me.patch', 'PATCH', '/api/v1/me', 'user', 'self', 2, true, '{ profile: { name?, institution?, level? } }', '200 { user }', ['bad_profile 400']),
  E('me.password', 'POST', '/api/v1/me/password', 'user', 'self', 2, true, '{ password, currentPassword? }', '200 { ok, user }. Other devices are signed out when a password is changed.', ['weak_password 400', 'wrong_current_password 403', 'too_many_attempts 429']),
  E('me.delete', 'DELETE', '/api/v1/me', 'user', 'self', 2, true, '', '200 { ok }. Deletes the account and everything of the person (docs/security/personal-data.md).'),
  E('me.export', 'GET', '/api/v1/me/export', 'user', 'self', 10, true, '', '200 JSON download (Content-Disposition attachment): every record held about the caller, in the groups of the personal-data inventory, without the password hash, tokens, other people\u2019s data or staff names. Five a day.', ['too_many_exports 429']),
  E('sessions.list', 'GET', '/api/v1/sessions', 'user', 'self', 2, true, '', '200 { sessions: [{ id, device, createdAt, lastSeenAt, current }] }'),
  E('sessions.revoke', 'DELETE', '/api/v1/sessions/:id', 'user', 'owner', 2, true, '', '200 { ok }'),
  E('sync.push', 'POST', '/api/v1/sync', 'candidate', 'self', 2, true, '{ items: [{ id, type, payload, at }] }, up to 100', '200 { accepted: [id], rejected: [id] }', ['bad_items 400']),
  E('staff.login', 'POST', '/api/v1/staff/login', 'public', 'none', 10, true, '{ email, password }', '200 { ok, step: "code" }. Emails a code. The answer never says whether the account is staff.', ['invalid_credentials 401', 'too_many_attempts 429', 'cooldown 429', 'mail_failed 502']),
  E('staff.verify', 'POST', '/api/v1/staff/verify', 'public', 'none', 10, true, '{ email, code }', '200 { ok, user }. Starts a session marked as staff that ends after 12 hours and is never renewed; staff endpoints refuse any other kind of session. A wrong, expired, used or never-issued code, and an email that is not staff, are all the same `invalid_code`.', ['invalid_code 400']),
  E('events.count', 'POST', '/api/v1/events', 'public', 'none', 13, false, '{ name: one of the E18 names, browser?: family }', '204. Counted by day, name and browser family. No user id, no cookie, no address.', ['bad_event 400']),
  // Exams
  E('skills.eligibility', 'GET', '/api/v1/skills/:skillId/eligibility', 'candidate', 'self', 5, true, '', '200 { eligible, reason?: "attempt_running" | "not_open" | "cap_reached" | "bank_exhausted", unlocksAt?, attemptsLeft, attemptId? }', ['unknown_skill 404']),
  E('attempts.start', 'POST', '/api/v1/attempts', 'candidate', 'self', 5, true, '{ skillId }', '201 { attempt: { id, skillId, state, deadlineAt, graceMs, paper: [{ position, itemId, kind, body }] } }. The paper never holds an answer key.', ['unknown_skill 404', 'not_eligible 409 (with reason and unlocksAt)', 'attempt_running 409 (with attemptId)']),
  E('attempts.list', 'GET', '/api/v1/attempts', 'candidate', 'self', 5, true, '?skillId', '200 { items: [{ id, skillId, state, score?, passed?, finalAt? }], next }'),
  E('attempts.get', 'GET', '/api/v1/attempts/:id', 'candidate', 'owner', 5, true, '', '200 { attempt }. While running, includes the saved answers so a phone can resume.'),
  E('attempts.answers', 'PUT', '/api/v1/attempts/:id/answers', 'candidate', 'owner', 5, true, '{ answers: [{ itemId, response, seq, elapsedMs, at }] }, up to 100', '200 { saved: [itemId], serverNow, deadlineAt }. An older seq never overwrites a newer one.', ['attempt_closed 409 (after the deadline and grace window)', 'bad_answers 400']),
  E('attempts.submit', 'POST', '/api/v1/attempts/:id/submit', 'candidate', 'owner', 5, true, '', '200 { state, passed?, score?, topicsToReview, nextAttemptAt?, hold? }. Same body as the result. Repeating it, or submitting after the server closed the attempt, returns the same result and never an error (E54).'),
  E('attempts.result', 'GET', '/api/v1/attempts/:id/result', 'candidate', 'owner', 5, true, '', '200 { state, passed?, score?, topicsToReview, nextAttemptAt?, badgeId?, hold?: { state } }. Never the questions.', ['not_graded 409']),
  E('attempts.contest', 'POST', '/api/v1/attempts/:id/contest', 'candidate', 'owner', 5, true, '{ note }', '201 { contestId, state: "open" }', ['bad_note 400', 'not_final 409', 'contest_window_closed 409 (14 days)', 'already_contested 409']),
  E('attempts.holdReply', 'POST', '/api/v1/attempts/:id/hold-reply', 'candidate', 'owner', 5, true, '{ note }', '200 { ok }', ['bad_note 400', 'no_open_hold 409']),
  E('attempts.report', 'POST', '/api/v1/attempts/:id/report', 'candidate', 'owner', 7, true, '{ itemId, note? }', '201 { ok } (200 { ok } when this person already reported that question). At most 3 per attempt and 10 a day; a second different reporter takes the question out of the bank (E70).', ['bad_report 400', 'bad_note 400', 'attempt_closed 409', 'too_many_reports 429']),
  E('extraTime.get', 'GET', '/api/v1/me/extra-time', 'candidate', 'self', 5, true, '', '200 { percent, options: [0, 25, 50, 100] }'),
  E('extraTime.put', 'PUT', '/api/v1/me/extra-time', 'candidate', 'self', 5, true, '{ percent: 0 | 25 | 50 | 100 }', '200 { percent, options }. No reason is asked. It applies to papers started after the change, and never shows on a badge or to a recruiter (E56).', ['bad_percent 400']),
  // Passport and sharing
  E('passport.get', 'GET', '/api/v1/passport', 'candidate', 'self', 8, true, '', '200 { skills: [{ skillId, state, badge?: { id, status, proofLevel, identityLevel, issuedAt, expiresAt } }], readiness: { verified, total } }'),
  E('badges.get', 'GET', '/api/v1/badges/:id', 'candidate', 'owner', 8, true, '', '200 { badge, status, jws }'),
  E('shares.create', 'POST', '/api/v1/shares', 'candidate', 'self', 8, true, '{ badgeIds: [id], expiresInDays: 1 to 90 }', '201 { id, url, expiresAt }', ['no_badges 400', 'bad_expiry 400', 'too_many_links 409']),
  E('shares.list', 'GET', '/api/v1/shares', 'candidate', 'self', 8, true, '', '200 { items: [{ id, badgeIds, createdAt, expiresAt, status, opens, lastOpenAt? }], next }. Opens are counted, never attributed.'),
  E('shares.revoke', 'DELETE', '/api/v1/shares/:id', 'candidate', 'owner', 8, true, '', '200 { ok }'),
  E('status.list', 'GET', '/status/badges.json', 'public', 'none', 8, true, '', '200 { statusList, expiresAt }. The signed status list (statuslist+jwt) of revoked, superseded and erased badges by position. Public; caches may keep it for 5 minutes.'),
  E('keys', 'GET', '/.well-known/skillink-keys.json', 'public', 'none', 8, true, '', '200 { keys: [{ kid, kty, crv, alg: "EdDSA", use, x, createdAt, retiredAt? }] }. Public keys only, retired ones included. Public; caches may keep it for 5 minutes.'),
  // Public pages (server-rendered HTML, no JavaScript needed)
  E('page.passport', 'GET', '/p/:id', 'public', 'public-id', 9, true, '?print | ?qr', '200 HTML: the person\u2019s name, one line per badge with its state, how it was proven and its dates, a verdict line, and the recruiter line. `?print` adds a print layout and the QR code, `?qr` shows the QR code large. A dead, unknown or malformed link gets 404 HTML that says \"This link is no longer available. Ask for a new one.\" and records the open only when the link is live (GET, not HEAD, not a link-preview robot). No script, hidden from search, never cached. 429 HTML when an address asks too often.'),
  E('page.badge', 'GET', '/b/:id', 'public', 'public-id', 9, true, '', '200 HTML: one badge, its state and the checks made. The holder\u2019s name is shown unless the badge is revoked or could not be checked; those two show no name. An unknown id gets the same 404 page as a dead link.'),
  E('page.verify', 'GET', '/verify', 'public', 'none', 9, true, '?code (a badge id or the signed code)', '200 HTML: a form, or the result for a code. 404 when no badge matches, 400 when the code does not check out or is not a code. The code is never echoed back. A tighter allowance per address than the other pages.'),
  E('page.how', 'GET', '/verify/how', 'public', 'none', 9, true, '', '200 HTML. How verification works.'),
  E('page.limits', 'GET', '/verify/limits', 'public', 'none', 9, true, '', '200 HTML. Honest limits.'),
  E('page.privacy', 'GET', '/privacy', 'public', 'none', 10, true, '', '200 HTML. What is kept, why, who sees it, for how long, and how to download or delete it. 404 until the lawyer has read it (E114, P2); a preview with SHOW_LEGAL_DRAFTS=1 says it is a draft at the top.'),
  E('page.terms', 'GET', '/terms', 'public', 'none', 10, true, '', '200 HTML. The rules for students, recruiters and anyone checking a badge. 404 until the lawyer has read it (E114, P2).'),
  E('page.preview', 'GET', '/share-preview.png', 'public', 'none', 9, true, '', '200 PNG, 1200 by 630: the one static image link previews use. Cacheable by anyone.'),
  // Candidate side of recruiting
  E('visibility.get', 'GET', '/api/v1/me/visibility', 'candidate', 'self', 8, true, '', '200 { discoverable, shownBadgeIds, blockedEmployerIds }'),
  E('visibility.put', 'PUT', '/api/v1/me/visibility', 'candidate', 'self', 8, true, '{ discoverable, shownBadgeIds }', '200 { discoverable, shownBadgeIds, blockedEmployerIds }', ['bad_badges 400']),
  E('views.list', 'GET', '/api/v1/me/views', 'candidate', 'self', 8, true, '', '200 { items: [{ employerId, employerName, at, blocked }], next }. An employer, never a person.'),
  E('blocks.create', 'POST', '/api/v1/me/blocks', 'candidate', 'self', 8, true, '{ employerId }, an id the candidate was shown', '200 { ok }. The candidate drops out of that employer\u2019s search and invites stop.', ['unknown_employer 404']),
  E('blocks.delete', 'DELETE', '/api/v1/me/blocks/:employerId', 'candidate', 'self', 8, true, '', '200 { ok }. Undoes a block; asking twice is fine.'),
  E('invites.list', 'GET', '/api/v1/me/invites', 'candidate', 'self', 11, true, '?cursor', '200 { items: [{ id, employerName, roleTitle, message, replyTo, sentAt, state }], next }. Newest first, 20 a page. The employer\u2019s id is never shown.', ['bad_cursor 400']),
  E('invites.decline', 'POST', '/api/v1/invites/:id/decline', 'candidate', 'owner', 11, true, '', '200 { ok }. Final for that employer: it cannot invite this person again. Asking twice is fine.', ['not_found 404']),
  E('invites.block', 'POST', '/api/v1/invites/:id/block', 'candidate', 'owner', 11, true, '', '200 { ok }. Blocks the employer: the person drops out of its search, shortlist and invitations. Asking twice is fine.', ['not_found 404']),
  E('reports.create', 'POST', '/api/v1/reports', 'candidate', 'self', 10, true, '{ kind: "question" | "result" | "listing" | "recruiter", targetId, note? (1000 characters) }', '201 { id }, or 200 { id, repeat: true } when this person already has an open report on it. A practice question, one of the caller\u2019s own results, a listing, or an employer that has viewed the caller; any other target is `bad_target`. Two different people reporting a question takes it out of the practice pack (E70).', ['bad_kind 400', 'bad_target 400', 'bad_note 400', 'too_many_reports 429']),
  E('jobs.list', 'GET', '/api/v1/jobs', 'public', 'none', 12, false, '?limit, cursor', '200 { items: [{ id, title, company, applyUrl, requiredSkillIds, expiresAt }], next }. Matching against the passport happens on the phone.'),
  // Recruiter side
  E('employer.create', 'POST', '/api/v1/employer', 'recruiter', 'self', 11, true, '{ name, website, hiringFor, roleTitle, cacNumber? }', '201 { employer: { id, state: "pending" } }. A CAC number is required when the account email is a free-mail address. The website must start with https://. At most 20 writes an hour per person.', ['already_joined 409', 'cac_required 400', 'bad_employer 400', 'too_many_attempts 429']),
  E('employer.get', 'GET', '/api/v1/employer', 'recruiter', 'self', 11, true, '', '200 { employer: { id, state, reason?, name, website, hiringFor, roleTitle, cacNumber } | null }. `reason` appears only in needs_info, not_approved and suspended. No id in the path: a recruiter reaches only their own record.'),
  E('employer.patch', 'PATCH', '/api/v1/employer', 'recruiter', 'self', 11, true, '{ name?, website?, hiringFor?, roleTitle?, cacNumber? }', '200 { employer }. From `needs_info` it moves the employer back to `pending`, but only if something actually changed (E108). While pending it stays pending. When approved only hiringFor and roleTitle may change (`locked` 409 for the rest, E117). Suspended and not approved are `closed` 409. Same write limit as create.', ['no_employer 404', 'bad_employer 400', 'cac_required 400', 'locked 409', 'closed 409', 'too_many_attempts 429']),
  E('checks.create', 'POST', '/api/v1/employer/checks', 'recruiter', 'self', 11, true, '{ input }, a share link, a badge link, a badge id or a signed badge code', '200 { passport: { via: link or badge, name, verdict, badges: [{ skillId, skill, state, word, how, detail, expiresAt }], notes } }, built from the same checks as the public page, so it can never say more or less. A link counts as opened, never by whom. Logged under recent checks when something was found. No employer approval needed. 60 attempts an hour per person, failed ones included.', ['link_unavailable 404', 'too_many_checks 429']),
  E('checks.list', 'GET', '/api/v1/employer/checks', 'recruiter', 'self', 11, true, '?cursor', '200 { items: [{ at, candidateName, badgeCount }], next }'),
  E('candidates.search', 'GET', '/api/v1/candidates', 'approved', 'employer', 11, true, '?career, skills (all of), minProof, minIdentity, cursor, limit', '200 { items: [{ handle, name, matched, shownBadges: [{ skillId, proofLevel, identityLevel, status }] }], next, capped }. Only discoverable people who have not blocked this employer; valid badges by default. `career` means at least one of its required skills, `skills` means all of them, and `matched` is how many of the career\u2019s required skills (or of the chosen skills) the person holds. Someone with nothing that counts today is not listed. 200 searches a day per employer. One search reaches at most its first 100 people: `capped` is true when there were more, and the person narrows it with a career or skills.', ['bad_query 400', 'bad_cursor 400', 'search_limit 429']),
  E('candidates.get', 'GET', '/api/v1/candidates/:handle', 'approved', 'employer', 11, true, '', '200 { candidate: { handle, name, identityLevel, badges }, shortlisted, invited }. Counts as a view: logged, and limited per day. A hidden, blocked, unknown or malformed handle is one answer, `not_found` 404; 100 such guesses a day per employer, then `lookup_limit` 429.', ['not_found 404', 'view_limit 429', 'lookup_limit 429']),
  E('shortlist.list', 'GET', '/api/v1/shortlist', 'approved', 'employer', 11, true, '', '200 { items: [{ handle, name, badges: [{ skillId, status, changed }] }] }'),
  E('shortlist.add', 'PUT', '/api/v1/shortlist/:handle', 'approved', 'employer', 11, true, '', '200 { ok }'),
  E('shortlist.remove', 'DELETE', '/api/v1/shortlist/:handle', 'approved', 'employer', 11, true, '', '200 { ok }'),
  E('invites.create', 'POST', '/api/v1/candidates/:handle/invite', 'approved', 'employer', 11, true, '{ roleTitle (100), message (500, optional), replyTo: email or web address starting with https:// }', '201 { id }. Emails the candidate; their address is never returned. Only to someone whose profile this employer has opened (`view_first` 409), once (`already_invited` 409), never again after a decline (`invite_declined` 409). A hidden, blocked or unknown person is `not_found` 404. 20 a day for a new employer, 50 after 30 days (`invite_limit` 429).', ['bad_invite 400', 'not_found 404', 'view_first 409', 'already_invited 409', 'invite_declined 409', 'invite_limit 429']),
  // Staff
  E('review.next', 'GET', '/api/v1/staff/review/next', 'staff', 'staff', 4, true, '?skillId', '200 { item, remaining } or { item: null, remaining: 0 }. The item has its answer key, history of earlier decisions and the state it is in. Never a question the reviewer wrote. Reported questions come first, then overdue, then new ones.', ['unknown_skill 400']),
  E('review.decide', 'POST', '/api/v1/staff/review/:itemId', 'staff', 'staff', 4, true, '{ decision: "approve" | "needs_change" | "retire", bank?: "practice" | "exam", note }', '200 { item: { id, state, bank, reviewBy } }. Approving makes the question live at once (E42) with a review-by date: 12 months for practice, 6 for exam (E44). needs_change sends it back to draft. A reviewed question can be approved, sent back or retired; a live one can only be retired.', ['note_required 400', 'bank_required 400', 'bad_decision 400', 'reviewer_is_author 403', 'not_found 404', 'bad_transition 409']),
  E('import.csv', 'POST', '/api/v1/staff/import', 'staff', 'staff', 4, true, 'text/csv body, up to 1 MB; ?dry=1 checks without saving', '200 { imported, checked, valid?, ids } or 422 { error: { code: "row_errors", errors: [{ row, field, message }], checked } }. Nothing is imported while any row has an error (E41). Rows may be comma or tab separated.', ['bad_csv 400', 'row_errors 422', 'too_large 413', 'unsupported_media_type 415', 'rate_limited 429']),
  E('items.list', 'GET', '/api/v1/staff/items', 'staff', 'staff', 4, true, '?state, skillId, bank, limit, cursor', '200 { items: [{ id, state, skillId, kind, bank, difficulty, stem, reviewBy, aiAssisted, createdAt }], next }', ['bad_cursor 400']),
  E('items.mine', 'GET', '/api/v1/staff/items/mine.csv', 'staff', 'staff', 4, true, '', '200 text/csv: the caller\u2019s own questions that were sent back, with the reviewer\u2019s note, ready to fix and paste again. Cells that a spreadsheet could read as a formula start with an apostrophe.'),
  E('content.report', 'GET', '/api/v1/staff/content/report', 'staff', 'staff', 4, true, '', '200 { at, rule, ready, skills: [{ skillId, name, paper, need, floor, liveExam, status: "ok" | "floor" | "short", shortBy, proposedExam, livePractice, waiting, overdue }] }. Items per skill against the 4-times rule.'),
  E('content.catalog', 'GET', '/api/v1/content/catalog', 'public', 'none', 4, true, '', '200 { skills: [{ id, name, summary, importance, prereqs, paper }], careers: [{ id, name, summary, required, preferred }] }. Careers and skills only; never a question.'),
  E('content.practice', 'GET', '/api/v1/content/practice/:skillId', 'public', 'none', 4, true, '', '200 { skillId, items: [{ id, kind, difficulty, stem, code?, options?, lines?, params?, answer data, why, sources }] }. The practice bank only, answers included on purpose. Exam questions never appear here.', ['unknown_skill 404']),
  E('queue.list', 'GET', '/api/v1/staff/queue', 'staff', 'staff', 10, true, '?kind: "report" | "hold" | "contest" (default report), state: "open" | "decided" (default open), cursor', '200 { items, next, counts: { report, hold, contest }, now }. Oldest first. Holds and contests carry decideBy (14 days after opening), late and daysLeft. No email or name appears. Reading holds or contests writes one audit row.', ['bad_kind 400', 'bad_state 400', 'bad_cursor 400']),
  E('queue.decide', 'POST', '/api/v1/staff/queue/:kind/:id/decide', 'staff', 'staff', 10, true, '{ decision, reason }. Report on a question: retire | keep; on a result: resolved | no_action; on a listing: expire | no_action; on a recruiter: suspend (admin only) | no_action. Hold: release | uphold. Contest: upheld | overturned.', '200 { ok }. A decision on a report closes every open report about the same target. The author of a question never decides a report about it.', ['reason_required 400', 'bad_decision 400', 'bad_transition 409', 'reviewer_is_author 403', 'not_found 404']),
  E('badges.revoke', 'POST', '/api/v1/staff/badges/:id/revoke', 'admin', 'staff', 10, true, '{ reason }', '200 { ok }. The signed status list changes, and the public pages say Revoked at once. The owner reads the reason on their own badge (E112), so the person writing it is told so.', ['reason_required 400', 'already_revoked 409', 'not_found 404']),
  E('employers.list', 'GET', '/api/v1/staff/employers', 'admin', 'staff', 10, true, '?state, cursor', '200 { items: [{ id, state, name, website, hiringFor, roleTitle, cacNumber, ownerEmailDomain, reason, decidedAt, createdAt }], next, counts }. The owner\u2019s email address is never shown, only its domain. Reading the list writes one audit row.', ['bad_state 400', 'bad_cursor 400']),
  E('employers.decide', 'POST', '/api/v1/staff/employers/:id/decide', 'admin', 'staff', 10, true, '{ decision: "approve" | "needs_info" | "not_approved" | "suspend" | "reinstate", reason }', '200 { employer }. Emails the recruiter the reason, and `emailed` says whether the email went. A reason is required for every decision except approve and reinstate. pending: approve, needs_info, not_approved; needs_info: approve, not_approved; not_approved: approve; approved: suspend; suspended: reinstate.', ['bad_decision 400', 'reason_required 400', 'bad_transition 409', 'not_found 404']),
  E('jobs.create', 'POST', '/api/v1/staff/jobs', 'admin', 'staff', 10, true, '{ title, company, applyUrl, requiredSkillIds (1 to 10 catalogue skills), expiresAt (a date like 2027-03-31 or milliseconds; 1 hour to 180 days from now) }', '201 { job }. The apply address must be https and a public site.', ['bad_job 400']),
  E('jobs.patch', 'PATCH', '/api/v1/staff/jobs/:id', 'admin', 'staff', 10, true, '{ title?, company?, applyUrl?, requiredSkillIds?, expiresAt? }', '200 { job }. A listing that has ended cannot be edited.', ['bad_job 400', 'job_expired 409', 'not_found 404']),
  E('jobs.expire', 'POST', '/api/v1/staff/jobs/:id/expire', 'admin', 'staff', 10, true, '', '200 { ok }. Safe to repeat: only the first tap writes an audit row.', ['not_found 404']),
  E('audit.list', 'GET', '/api/v1/staff/audit', 'admin', 'staff', 10, true, '?action, subjectType, subjectId, cursor', '200 { items: [{ seq, at, actorId, actorRole, action, subjectType, subjectId, detail }], next }. Newest first. The first page of a search writes one audit row.', ['bad_filter 400', 'bad_cursor 400']),
  E('audit.csv', 'GET', '/api/v1/staff/audit.csv', 'admin', 'staff', 10, true, '?action, subjectType, subjectId', '200 text/csv download of the same search, newest first, up to 5,000 rows. Every cell that a spreadsheet could read as a formula is neutralised (E40). Writes one audit row.', ['bad_filter 400']),
  E('jobs.staffList', 'GET', '/api/v1/staff/jobs', 'admin', 'staff', 10, true, '?state: "live" | "expired" | "all"', '200 { items: [{ id, title, company, applyUrl, requiredSkillIds, listedAt, expiresAt, live }] }. The public list for students is jobs.list (chat 12).'),
];
