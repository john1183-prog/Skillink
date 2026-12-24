// Dev and render checks only: a candidate with a real signed badge and a passport link, and a roster of people who chose to be found,
// for the recruiter screens (chat 11).
// Writes <DATA_DIR>/seed.json with { shareId, badgeId, code, people: { <name>: <user id> } }. Usage: DATA_DIR=... PUBLIC_URL=... node tools/seed-hire.mjs
import { mkdirSync, writeFileSync } from 'node:fs';
import { loadConfig } from '../server/lib/config.js';
import { generateSigningKey } from '../server/lib/jws.js';
import { attempt, badgeOf, SKILL } from '../test/helpers/credentials.js';
import { boot, seedBank } from '../test/helpers/exam.js';

const config = loadConfig(process.env);
// The dev server keeps its signing key in <DATA_DIR>/dev-signing-key.json. The seed signs with that same key, so the badge verifies
// on the live server (the test harness would otherwise sign with a throwaway key and every badge would read as could not be checked).
const key = JSON.stringify(generateSigningKey().privateJwk);
mkdirSync(config.dataDir, { recursive: true });
writeFileSync(`${config.dataDir}/dev-signing-key.json`, key, { mode: 0o600 });
const s = await boot({ dbFile: config.dbFile ?? `${config.dataDir}/skillink.db`, t0: Date.now() - 8 * 3_600_000, env: { SKILLINK_SIGNING_KEY: key } });
// Passing an exam moves this clock forward six minutes, so it starts eight hours back (room for about 80 exams): otherwise a badge is dated
// in the future and the live server (correctly) says it is not valid yet. The end of this file checks it.
for (const k of [SKILL, 'sql-basics', 'statistics', 'html-css']) seedBank(s.app.db, k, 40, { now: s.clock.t });
const ann = s.user('seed-ann');
s.app.db.prepare('UPDATE users SET profile = ? WHERE id = ?').run(JSON.stringify({ name: 'Ada Obi' }), 'seed-ann');
await attempt(s, ann, 10);
const badge = badgeOf(s, 'seed-ann');
const made = await s.call('POST', '/api/v1/shares', { cookie: ann, body: { badgeIds: [badge.id], expiresInDays: 30 } });

// ---- People who chose to be found (T8 onwards). Everyone has a real signed badge; the odd ones are made odd afterwards, in the database.
const DAY = 86_400_000;
const people = { 'Ada Obi': 'seed-ann' };
const rows = (sql, ...a) => s.app.db.prepare(sql).all(...a);
async function person(id, name, skills, { show = true, discoverable = true, school = false, ends = null } = {}) {
  const cookie = s.user(id);
  s.app.db.prepare('UPDATE users SET profile = ? WHERE id = ?').run(JSON.stringify(name ? { name } : {}), id);
  for (const k of skills) await attempt(s, cookie, 10, { skill: k });
  const ids = rows('SELECT id FROM badges WHERE user_id = ? ORDER BY seq', id).map((b) => b.id);
  // Choosing what to show is refused for a badge that no longer counts, so the choice is made first and the badge is changed after it.
  const r = await s.call('PUT', '/api/v1/me/visibility', { cookie, body: { discoverable, shownBadgeIds: show ? ids : [] } });
  if (r.status !== 200) throw new Error(`visibility for ${id}: ${r.status} ${r.text.slice(0, 200)}`);
  if (school) {
    s.app.db.prepare("UPDATE badges SET identity_level = 'school_email' WHERE user_id = ?").run(id);
    s.app.db.prepare('UPDATE users SET school_email = ? WHERE id = ?').run(`${id}@futa.edu.ng`, id);
  }
  if (ends !== null) s.app.db.prepare('UPDATE badges SET issued_at = MIN(issued_at, ? - 2 * 86400000), expires_at = ? WHERE user_id = ?').run(Date.now() + ends * DAY, Date.now() + ends * DAY, id); // the table wants issued before expires
  if (name) people[name] = id;
}
// Ada is findable too (her passport link above is unchanged).
{ const r = await s.call('PUT', '/api/v1/me/visibility', { cookie: ann, body: { discoverable: true, shownBadgeIds: [badge.id] } }); if (r.status !== 200) throw new Error('visibility for ada'); }
const PY = SKILL, SQL = 'sql-basics', ST = 'statistics', WEB = 'html-css';
await person('seed-bola', 'Bola Eze', [PY, SQL]);
await person('seed-chi', 'Chi Nwosu', [PY, SQL, ST], { school: true });                 // 3 of the 4 skills a data analyst needs
await person('seed-dayo', 'Dayo Ali', [ST], { school: true });
await person('seed-ife', 'Ife Adeyemi', [PY], { ends: 20 });                              // expiring soon
await person('seed-tunde', 'Oluwafunmilayo Chukwuemeka Abdulrahman-Okonkwo', [PY, WEB]);  // a very long name, for narrow screens
await person('seed-zed', 'Zed <b>Bold</b> <img src=x onerror=alert(1)>', [SQL]);           // typed text is shown as text, never as markup
await person('seed-nameless', null, [PY]);                                                // no name given
await person('seed-hidden', 'Hidden Hana', [PY], { show: false });                         // findable, shows nothing: never listed
await person('seed-private', 'Private Pat', [PY], { discoverable: false });                // never said yes: never listed
await person('seed-old', 'Gus Okon', [PY], { ends: -1 });                                  // her only badge has ended: never listed
// Twenty more so that one page of 20 is not enough and Show more has something to fetch.
const FIRST = ['Amaka', 'Bayo', 'Chidi', 'Doyin', 'Emeka', 'Funke', 'Gozie', 'Hauwa', 'Ikenna', 'Jide', 'Kemi', 'Lekan', 'Mide', 'Nneka', 'Obinna', 'Peju', 'Rotimi', 'Sade', 'Tobi', 'Uche'];
for (const [i, n] of FIRST.entries()) await person(`seed-p${i}`, `${n} ${['Okafor', 'Balogun', 'Danjuma', 'Nwachukwu'][i % 4]}`, [[PY], [SQL], [WEB], [PY, SQL], [ST]][i % 5], { school: i % 7 === 0 });
if (s.clock.t > Date.now()) throw new Error('the seed clock ran into the future: start it further back');
writeFileSync(`${config.dataDir}/seed.json`, JSON.stringify({ shareId: made.json.id, badgeId: badge.id, code: badge.jws, people }));
s.close();
