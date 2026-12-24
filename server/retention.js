// The 24-month retention periods of docs/security/personal-data.md (E136). Shorter ones (share links, checks, Seen by,
// invitations) are pruned where they live. Deleting is for good, so every rule names what has ended, never what is still open.
export const RETENTION_MS = 63_115_200_000; // two years of 365.25 days, the figure the insert-only triggers use

export function pruneOld({ db, now }) {
  const t = now();
  // The logs' triggers compare with the machine's clock, so never ask to delete anything younger than that allows.
  const cut = Math.min(t, Date.now()) - RETENTION_MS - 1000;
  const run = (sql, ...args) => Number(db.prepare(sql).run(...args).changes);
  db.exec('BEGIN IMMEDIATE');
  try {
    const gone = {
      // A badge goes 24 months after it ends, unless a badge that stays points to it as its replacement.
      badges: run(`WITH RECURSIVE keep(seq, by_id) AS (
          SELECT seq, superseded_by FROM badges WHERE expires_at >= ?
          UNION SELECT b.seq, b.superseded_by FROM badges b JOIN keep k ON b.id = k.by_id)
        DELETE FROM badges WHERE seq NOT IN (SELECT seq FROM keep)`, cut),
      // A final result, with its paper, answers, hold and contest. One that still has a badge stays with the badge, because
      // removing it would remove the badge too. Held and contested results are still waiting for a person, so they stay.
      attempts: run("DELETE FROM attempts WHERE state = 'final' AND final_at < ? AND NOT EXISTS (SELECT 1 FROM badges b WHERE b.attempt_id = attempts.id)", cut),
      reports: run("DELETE FROM reports WHERE state = 'decided' AND decided_at < ?", cut),
      badgeLog: run('DELETE FROM badge_log WHERE at < ?', cut),
      auditLog: run('DELETE FROM audit_log WHERE at < ?', cut),
      eventCounts: run('DELETE FROM event_counts WHERE day < ?', new Date(t - RETENTION_MS).toISOString().slice(0, 10)),
      // Already unusable once past their end.
      sessions: run('DELETE FROM sessions WHERE expires_at < ?', t),
      loginCodes: run('DELETE FROM login_codes WHERE expires_at < ?', t),
      schoolCodes: run('DELETE FROM school_codes WHERE expires_at < ?', t),
      staffCodes: run('DELETE FROM staff_codes WHERE expires_at < ?', t),
    };
    db.exec('COMMIT');
    return gone;
  } catch (err) { db.exec('ROLLBACK'); throw err; }
}
