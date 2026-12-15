// Dev and render checks only: data for the staff screens (chat 10): a held result, a contested result, a passed badge, a practice
// question reported by two people, two employers waiting (one with awkward text), and one listing. Writes <DATA_DIR>/seed.json.
// Usage: DATA_DIR=... node tools/seed-staff.mjs
import { writeFileSync } from 'node:fs';
import { loadConfig } from '../server/lib/config.js';
import { attempt, badgeOf, SKILL } from '../test/helpers/credentials.js';
import { boot, seedBank, DAY } from '../test/helpers/exam.js';

const config = loadConfig(process.env);
const s = await boot({ dbFile: config.dbFile ?? `${config.dataDir}/skillink.db` });
seedBank(s.app.db, SKILL, 40, { now: s.clock.t });
const [ann, bob, cat, dee] = ['seed-ann', 'seed-bob', 'seed-cat', 'seed-dee'].map((id) => s.user(id));
void dee;
await attempt(s, ann, 10, { elapsedMs: 300 });
const lost = await attempt(s, bob, 2);
await s.call('POST', `/api/v1/attempts/${lost.a.id}/contest`, { cookie: bob, body: { note: 'Question 4 had two right answers, I think.' } });
await attempt(s, cat, 10);
const badge = badgeOf(s, 'seed-cat');
const db = s.app.db;
db.prepare("INSERT INTO items (id, state, skill_id, kind, body, answer_key, bank, review_by, author_id, created_at, updated_at) VALUES ('seed-q1', 'live', ?, 'mcq', ?, '{\"correct\":0}', 'practice', ?, 'someone-else', 1, 1)")
  .run(SKILL, JSON.stringify({ stem: 'Which of these is a Python list that holds the numbers one, two and three in that order?', options: ['a', 'b', 'c', 'd'] }), s.clock.t + 300 * DAY);
for (const who of [ann, bob]) await s.call('POST', '/api/v1/reports', { cookie: who, body: { kind: 'question', targetId: 'seed-q1', note: 'The answer key looks wrong to me.' } });
for (const [id, name, site, extra] of [['seed-e1', 'Acme Analytics Ltd', 'https://acme-analytics.example', 'Junior analysts'], ['seed-e2', 'A very long company name that keeps going to test how the card wraps on a narrow phone screen', 'https://example.com/a/very/long/path/that/never/seems/to/end/and/keeps/going/on/and/on/and/on', '<b>Not bold</b> & friends']]) {
  db.prepare("INSERT OR IGNORE INTO users (id, email, created_at, last_seen_at, role) VALUES (?, ?, 1, 1, 'recruiter')").run(`own-${id}`, `${id}@gmail.com`);
  db.prepare("INSERT INTO employers (id, state, owner_id, name, website, hiring_for, role_title, cac_number, created_at, updated_at) VALUES (?, 'pending', ?, ?, ?, ?, 'Talent partner', 'RC 123456', ?, ?)").run(id, `own-${id}`, name, site, extra, s.clock.t, s.clock.t);
}
const adm = s.user('seed-adm', 'admin');
await s.call('POST', '/api/v1/staff/jobs', { cookie: adm, body: { title: 'Junior data analyst', company: 'Acme Analytics Ltd', applyUrl: 'https://acme-analytics.example/jobs/12', requiredSkillIds: [SKILL], expiresAt: s.clock.t + 40 * DAY } });
writeFileSync(`${config.dataDir}/seed.json`, JSON.stringify({ badgeId: badge.id }));
s.close();
console.log('seeded: a hold, a contest, a badge', badge.id);
