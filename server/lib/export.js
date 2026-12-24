// "Download my data" (chat 10, E111): every record held about the caller, in the groups of docs/security/personal-data.md.
// It never holds the password hash, a session token, a signing key, anyone else's data, or a staff member's identity.
const json = (s, d = null) => { try { return JSON.parse(s); } catch { return d; } };

export function exportMe({ db, now }, user) {
  const all = (sql, ...p) => db.prepare(sql).all(...p);
  const u = db.prepare('SELECT * FROM users WHERE id = ?').get(user.id);
  const attempts = all('SELECT * FROM attempts WHERE user_id = ? ORDER BY issued_at', user.id);
  const ids = attempts.map((a) => a.id);
  const inIds = ids.length ? ids.map(() => '?').join(',') : "''";
  const badges = all('SELECT * FROM badges WHERE user_id = ? ORDER BY seq', user.id);
  const badgeIds = badges.map((b) => b.id);
  const vis = db.prepare('SELECT * FROM candidate_visibility WHERE user_id = ?').get(user.id);
  const employer = db.prepare('SELECT * FROM employers WHERE owner_id = ?').get(user.id);
  const subjects = [user.id, ...ids, ...badgeIds, ...(employer ? [employer.id] : [])];
  return {
    about: { generatedAt: now(), note: 'Everything Skillink holds about this account. It leaves out your password hash and sign-in tokens, other people\u2019s data, and staff names. Backups and logs age out on their own (see the Privacy page).' },
    account: { id: u.id, email: u.email, role: u.role, profile: json(u.profile, {}), createdAt: u.created_at, lastSeenAt: u.last_seen_at, schoolEmail: u.school_email, hasPassword: Boolean(u.password_hash), extraTimePercent: u.extra_time_pct },
    devices: all('SELECT created_at, last_seen_at, expires_at, user_agent FROM sessions WHERE user_id = ? ORDER BY created_at', user.id).map((s) => ({ signedInAt: s.created_at, lastSeenAt: s.last_seen_at, endsAt: s.expires_at, device: s.user_agent })),
    practice: all('SELECT type, payload, client_at, received_at FROM sync_items WHERE user_id = ? ORDER BY client_at', user.id).map((r) => ({ type: r.type, payload: json(r.payload), clientAt: r.client_at, receivedAt: r.received_at })),
    exams: attempts.map((a) => ({
      id: a.id, skillId: a.skill_id, state: a.state, issuedAt: a.issued_at, startedAt: a.started_at, deadlineAt: a.deadline_at, submittedAt: a.submitted_at, finalAt: a.final_at,
      score: a.score, passed: a.passed === null ? null : a.passed === 1, passMark: a.pass_mark, bankVersion: a.bank_version, proofLevel: a.proof_level, extraTimeMs: a.extra_time_ms,
      topicsToReview: json(a.topics_to_review, []), nextAttemptAt: a.next_attempt_at, signals: json(a.signals, {}),
      answers: all('SELECT item_id, response, elapsed_ms, client_at, received_at FROM answers WHERE attempt_id = ? ORDER BY item_id', a.id).map((r) => ({ questionId: r.item_id, response: json(r.response), elapsedMs: r.elapsed_ms, clientAt: r.client_at, receivedAt: r.received_at })),
    })),
    holds: all(`SELECT attempt_id, signal, candidate_reply, replied_at, decision, reason, opened_at, decided_at FROM holds WHERE attempt_id IN (${inIds})`, ...ids).map((h) => ({ examId: h.attempt_id, signal: h.signal, yourReply: h.candidate_reply, repliedAt: h.replied_at, decision: h.decision, reason: h.reason, openedAt: h.opened_at, decidedAt: h.decided_at })),
    contests: all(`SELECT attempt_id, note, outcome, reason, opened_at, decided_at FROM contests WHERE attempt_id IN (${inIds})`, ...ids).map((c) => ({ examId: c.attempt_id, yourNote: c.note, outcome: c.outcome, reason: c.reason, openedAt: c.opened_at, decidedAt: c.decided_at })),
    badges: badges.map((b) => ({ id: b.id, skillId: b.skill_id, examId: b.attempt_id, proofLevel: b.proof_level, identityLevel: b.identity_level, bankVersion: b.bank_version, issuedAt: b.issued_at, expiresAt: b.expires_at, revokedAt: b.revoked_at, revokeReason: b.revoke_reason, replacedBy: b.superseded_by, signedToken: b.jws })),
    shareLinks: all('SELECT id, badge_ids, created_at, expires_at, revoked_at, (SELECT COUNT(*) FROM link_opens o WHERE o.link_id = share_links.id) AS opens FROM share_links WHERE user_id = ? ORDER BY created_at', user.id).map((l) => ({ id: l.id, badgeIds: json(l.badge_ids, []), createdAt: l.created_at, expiresAt: l.expires_at, revokedAt: l.revoked_at, timesOpened: l.opens })),
    visibility: vis ? { discoverable: vis.discoverable === 1, handle: vis.handle, badgesShown: json(vis.shown_badge_ids, []), updatedAt: vis.updated_at } : null,
    seenBy: all('SELECT e.name, v.at FROM employer_views v JOIN employers e ON e.id = v.employer_id WHERE v.candidate_id = ? ORDER BY v.at', user.id).map((r) => ({ employer: r.name, at: r.at })),
    blocks: all('SELECT e.name, b.at FROM employer_blocks b JOIN employers e ON e.id = b.employer_id WHERE b.candidate_id = ? ORDER BY b.at', user.id).map((r) => ({ employer: r.name, at: r.at })),
    invites: all('SELECT i.state, e.name, i.role_title, i.message, i.sent_at, i.decided_at FROM invites i JOIN employers e ON e.id = i.employer_id WHERE i.candidate_id = ? ORDER BY i.sent_at', user.id).map((r) => ({ employer: r.name, role: r.role_title, message: r.message, state: r.state, sentAt: r.sent_at, decidedAt: r.decided_at })),
    reportsYouSent: all('SELECT kind, target_id, note, state, decision, reason, created_at, decided_at FROM reports WHERE reporter_id = ? ORDER BY created_at', user.id).map((r) => ({ about: r.kind, targetId: r.target_id, yourNote: r.note, state: r.state, decision: r.decision, reason: r.reason, sentAt: r.created_at, decidedAt: r.decided_at })),
    checks: all('SELECT c.at, c.badge_count FROM recruiter_checks c WHERE c.recruiter_id = ? ORDER BY c.at', user.id).map((r) => ({ at: r.at, badgeCount: r.badge_count })),
    employer: employer ? { id: employer.id, state: employer.state, name: employer.name, website: employer.website, hiringFor: employer.hiring_for, roleTitle: employer.role_title, cacNumber: employer.cac_number, reason: employer.reason, createdAt: employer.created_at } : null,
    shortlist: employer ? all('SELECT v.handle, s.added_at FROM shortlist_entries s JOIN candidate_visibility v ON v.user_id = s.candidate_id WHERE s.employer_id = ? ORDER BY s.added_at', employer.id).map((r) => ({ candidateHandle: r.handle, addedAt: r.added_at })) : [],
    jobsPosted: employer ? all('SELECT title, apply_url, required_skill_ids, listed_at, expires_at FROM jobs WHERE employer_id = ? ORDER BY listed_at', employer.id).map((r) => ({ title: r.title, applyUrl: r.apply_url, requiredSkillIds: JSON.parse(r.required_skill_ids), listedAt: r.listed_at, expiresAt: r.expires_at })) : [],
    invitesSent: employer ? all('SELECT sent_at, role_title, message, reply_to FROM invites WHERE employer_id = ? ORDER BY sent_at', employer.id).map((r) => ({ sentAt: r.sent_at, roleTitle: r.role_title, message: r.message, replyTo: r.reply_to })) : [],
    staffActionsAboutYou: all(`SELECT at, actor_role, action, subject_type, detail FROM audit_log WHERE subject_id IN (${subjects.map(() => '?').join(',')}) ORDER BY seq`, ...subjects).map((r) => ({ at: r.at, byRole: r.actor_role, action: r.action, about: r.subject_type, detail: json(r.detail, {}) })),
  };
}
