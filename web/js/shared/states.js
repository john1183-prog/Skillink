// State machines from the design lock, section 6. Plain data and pure functions, shared by the
// server (imported by relative path) and the browser (served as a module). No dependencies.

// Stored machines: a person or the server's own action moves them, and each move is written down.
export const MACHINES = {
  attempt: {
    start: 'issued',
    moves: {
      issued: ['in_progress', 'submitted'], // a paper never opened is closed by the server at deadline + grace
      in_progress: ['submitted'],
      submitted: ['graded'],
      graded: ['held', 'final'],
      held: ['final'],
      final: ['contested'],
      contested: ['final'],
    },
  },
  question: {
    start: 'draft',
    moves: {
      draft: ['in_review'],
      in_review: ['approved', 'draft', 'retired'], // draft again = "Needs change"; a reviewer is never the author
      approved: ['live'],
      live: ['overdue', 'reported', 'retired'],
      overdue: ['in_review', 'retired'],
      reported: ['in_review', 'retired'],
      retired: [],
    },
  },
  employer: {
    start: 'pending',
    moves: {
      pending: ['needs_info', 'approved', 'not_approved'],
      needs_info: ['pending', 'approved', 'not_approved'], // back to pending when the recruiter replies
      approved: ['suspended'],
      suspended: ['approved'],
      not_approved: [],
    },
  },
  invite: {
    start: 'sent',
    moves: { sent: ['declined', 'blocked'], declined: ['blocked'], blocked: [] },
  },
  // Reports, holds and contests all wait for a person, who decides with a written reason.
  review_case: { start: 'open', moves: { open: ['decided'], decided: [] } },
};

export const states = (machine) => Object.keys(MACHINES[machine].moves);
export const canMove = (machine, from, to) => Boolean(MACHINES[machine]?.moves[from]?.includes(to));
export const isTerminal = (machine, state) => MACHINES[machine]?.moves[state]?.length === 0;

// Derived machines: time and evidence decide, so nothing is stored that could go stale.
export const EXPIRING_DAYS = 60;
const DAY = 86_400_000;

// badge: { expiresAt, revokedAt?, supersededBy? }, times in Unix milliseconds.
export function badgeStatus({ expiresAt, revokedAt = null, supersededBy = null }, now) {
  if (revokedAt != null) return 'revoked';
  if (supersededBy != null) return 'superseded';
  if (now >= expiresAt) return 'expired';
  return expiresAt - now <= EXPIRING_DAYS * DAY ? 'expiring' : 'valid';
}

export function linkStatus({ expiresAt, revokedAt = null }, now) {
  if (revokedAt != null) return 'revoked';
  return now >= expiresAt ? 'expired' : 'active';
}

// Skill state comes from evidence, never from what a person says. Pass the candidate's latest badge for
// the skill; a revoked or superseded badge is ignored, so the state falls back to practice evidence.
export function skillState({ practised = false, ready = false, badge = null } = {}, now) {
  if (badge) {
    const s = badgeStatus(badge, now);
    if (s === 'valid') return 'verified';
    if (s === 'expiring' || s === 'expired') return s;
  }
  if (ready) return 'ready';
  return practised ? 'practising' : 'not_started';
}
