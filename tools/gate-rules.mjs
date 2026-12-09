// When the load gate passes and fails (E71). Kept apart from tools/exam-gates.mjs so a test can read it without starting servers.
// A slow shared CI runner can push one measurement of the answer-save p95 over the limit while every response is fine, so a
// slow measurement is taken again and the gate fails only when two in a row are slow. A bad response (a wrong status or a wrong
// score) is a correctness failure, not noise: it fails at once and is never measured again.
export const LIMIT_MS = 100;
export const MOST_RUNS = 2;

const slow = (r) => r.p95 >= LIMIT_MS;

// runs: [{ p95, bad }] in the order they were taken. True when another measurement should be taken.
export const needsAnother = (runs) => runs.length > 0 && runs.length < MOST_RUNS && runs.every((r) => r.bad === 0 && slow(r));

// Returns { ok, why }. why is empty when ok.
export function loadVerdict(runs) {
  if (!runs.length) return { ok: false, why: 'load: no measurement was taken' };
  const bad = runs.reduce((n, r) => n + r.bad, 0);
  if (bad) return { ok: false, why: `load: ${bad} bad response${bad === 1 ? '' : 's'}` };
  const last = runs[runs.length - 1];
  if (!slow(last)) return { ok: true, why: '' };
  if (runs.length < MOST_RUNS) return { ok: false, why: `load: answer save p95 ${last.p95.toFixed(1)} ms (limit under ${LIMIT_MS} ms) and not yet measured again` };
  return { ok: false, why: `load: answer save p95 over ${LIMIT_MS} ms twice in a row (${runs.map((r) => r.p95.toFixed(1)).join(' ms, then ')} ms)` };
}
