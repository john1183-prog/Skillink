// When the load gate passes and fails (E71). Kept apart from tools/exam-gates.mjs so a test can read it without starting servers.
// A slow shared CI runner can push a measurement of the answer-save p95 over the limit while every response is fine. Two
// measurements taken seconds apart are not independent (CI read 635 ms and then 927 ms for a commit that changed only a data
// file), so a slow measurement is taken again after a pause, up to three, and the gate fails only when every run is slow. Chat 13
// raised this from three runs to five, 20 s apart (E139): three slow runs in a row happened on CI with no server change. A real regression is slow every time. A bad response (a wrong status or a wrong score) is a
// correctness failure, not noise: it fails at once and is never measured again.
export const LIMIT_MS = 100;
export const MOST_RUNS = 5;
export const PAUSE_MS = 20_000; // between one slow measurement and the next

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
  return { ok: false, why: `load: answer save p95 over ${LIMIT_MS} ms ${MOST_RUNS} times in a row (${runs.map((r) => r.p95.toFixed(1)).join(' ms, then ')} ms)` };
}
