// One check of a running service, for a scheduler or an uptime service: node tools/monitor.mjs https://host
// Prints one line per check and exits 1 if any fails. Reads public endpoints only, so it handles no personal data.
const base = process.argv[2]?.replace(/\/+$/, '');
if (!base) { console.error('Usage: node tools/monitor.mjs https://host'); process.exit(2); }

const CHECKS = [
  ['health', '/api/health', (b) => b.ok === true],
  ['signing keys', '/.well-known/skillink-keys.json', (b) => b.keys.length > 0],
  // Badges cannot be checked once this expires.
  ['status list', '/status/badges.json', (b) => typeof b.statusList === 'string' && b.expiresAt > Date.now()],
];
let failed = 0;
for (const [name, path, good] of CHECKS) {
  let why = '';
  try {
    const res = await fetch(base + path, { signal: AbortSignal.timeout(10_000) });
    if (!res.ok) why = `answered ${res.status}`;
    else if (!good(await res.json())) why = 'answered, but not as expected';
  } catch (err) { why = err.name === 'TimeoutError' ? 'no answer in 10 s' : 'could not be reached'; }
  if (why) failed++;
  console.log(`${why ? 'FAIL' : 'ok  '} ${name}${why ? `: ${why}` : ''}`);
}
process.exit(failed ? 1 : 0);
