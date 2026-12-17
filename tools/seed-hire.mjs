// Dev and render checks only: a candidate with a real signed badge and a passport link, for the recruiter screens (chat 11).
// Writes <DATA_DIR>/seed.json with { shareId, badgeId, code }. Usage: DATA_DIR=... PUBLIC_URL=... node tools/seed-hire.mjs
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
const s = await boot({ dbFile: config.dbFile ?? `${config.dataDir}/skillink.db`, t0: Date.now() - 2 * 3_600_000, env: { SKILLINK_SIGNING_KEY: key } });
// Passing the exam moves this clock forward, so it starts two hours back: otherwise the badge is dated in the future and the live server
// (correctly) says it is not valid yet.
seedBank(s.app.db, SKILL, 40, { now: s.clock.t });
const ann = s.user('seed-ann');
s.app.db.prepare('UPDATE users SET profile = ? WHERE id = ?').run(JSON.stringify({ name: 'Ada Obi' }), 'seed-ann');
await attempt(s, ann, 10);
const badge = badgeOf(s, 'seed-ann');
const made = await s.call('POST', '/api/v1/shares', { cookie: ann, body: { badgeIds: [badge.id], expiresInDays: 30 } });
writeFileSync(`${config.dataDir}/seed.json`, JSON.stringify({ shareId: made.json.id, badgeId: badge.id, code: badge.jws }));
s.close();
