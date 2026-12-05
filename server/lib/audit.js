// Appends one row to the insert-only audit log. `detail` holds ids and reasons, never names or emails.
export function audit({ db, now }, { actorId, actorRole, action, subjectType, subjectId, detail = {} }) {
  db.prepare('INSERT INTO audit_log (at, actor_id, actor_role, action, subject_type, subject_id, detail) VALUES (?, ?, ?, ?, ?, ?, ?)')
    .run(now(), actorId, actorRole, action, subjectType, subjectId, JSON.stringify(detail));
}
