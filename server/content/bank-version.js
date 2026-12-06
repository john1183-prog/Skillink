// What a bank version is (E49): for one skill, a whole number that starts at 1 and goes up by one every time the set of
// live, in-date exam questions changes (one goes live, or one is retired, reported or expires). It is not a count of
// questions. It answers "which pool was this paper drawn from?", so attempts and badges can be compared like for like.
// This file knows nothing about questions themselves, so the content code may import it without touching the banks.
export const currentVersion = ({ db }, skillId) => db.prepare('SELECT version FROM bank_versions WHERE skill_id = ?').get(skillId)?.version ?? 1;

// Call inside the same transaction as the change that alters the pool. Returns the new version.
export function bumpVersion({ db, now }, skillId) {
  db.prepare('INSERT INTO bank_versions (skill_id, version, changed_at) VALUES (?, 2, ?) ON CONFLICT(skill_id) DO UPDATE SET version = version + 1, changed_at = excluded.changed_at').run(skillId, now());
  return currentVersion({ db }, skillId);
}
