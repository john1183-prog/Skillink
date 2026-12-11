// The insert-only badge log (013). Every change to what a badge means is one row here, written in the same transaction as the change.
export function logBadge({ db, now }, { badgeSeq, badgeId, event, actorRole, reason = '' }) {
  db.prepare('INSERT INTO badge_log (at, badge_seq, badge_id, event, actor_role, reason) VALUES (?, ?, ?, ?, ?, ?)')
    .run(now(), badgeSeq, badgeId, event, actorRole, reason);
}

// Account deletion: every badge the person still holds stops verifying anywhere, and the row that remains names no one.
// Call inside the transaction that deletes the user.
export function eraseBadgesOf(ctx, userId) {
  const rows = ctx.db.prepare('SELECT seq, id FROM badges WHERE user_id = ? AND revoked_at IS NULL AND superseded_by IS NULL').all(userId);
  for (const r of rows) logBadge(ctx, { badgeSeq: r.seq, badgeId: r.id, event: 'erased', actorRole: 'system', reason: 'account_deleted' });
  return rows.length;
}
