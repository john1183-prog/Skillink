// What this phone keeps for an exam in progress: the paper as the server sent it (never a key), the candidate's answers and
// what is still waiting to upload. Keys start with "p:" so signing out wipes them with the rest of the learner's data.
import { del, kvGet, kvSet } from './db.js';
import { api } from './api.js';
import { markSent, pendingOf, TERMS } from '../shared/exam.js';

const OPEN = 'p:x:open';
const RUN = (id) => `p:x:${id}`;
let chain = Promise.resolve();
const queued = (fn) => (chain = chain.then(fn, fn).catch(() => {}));

export const getOpenExam = () => kvGet(OPEN).catch(() => null);
export const setOpenExam = (attemptId, skillId, until) => kvSet(OPEN, { attemptId, skillId, until }).catch(() => {});
export const clearOpenExam = () => del('kv', OPEN).catch(() => {});
export const loadRun = (id) => kvGet(RUN(id)).catch(() => null);
export const dropRun = (id) => del('kv', RUN(id)).catch(() => {});
export const saveRun = (run) => queued(() => kvSet(RUN(run.id), JSON.parse(JSON.stringify(run))));

export function newRun(attempt, now) {
  return { id: attempt.id, skillId: attempt.skillId, deadlineAt: attempt.deadlineAt, graceMs: attempt.graceMs, offset: attempt.serverNow - now, paper: attempt.paper.map(({ position, itemId, kind, body }) => ({ position, itemId, kind, body })), answers: {}, marked: [], spent: {}, hidden: { n: 0, ms: 0 }, reports: [], cur: 0 };
}

// Sends what is waiting. Resolves { ok, closed, rejected }: closed means the server has ended the attempt (go to the result);
// ok false means try again later (offline or a server error); rejected counts answers the server refused as malformed.
export async function upload(run) {
  let rejected = 0;
  for (;;) {
    const batch = pendingOf(run).slice(0, 20);
    if (!batch.length) break;
    const res = await api(`/api/v1/attempts/${run.id}/answers`, { method: 'PUT', body: { answers: batch, signals: { tabHidden: run.hidden.n, hiddenMs: Math.round(run.hidden.ms) } } });
    if (res.ok) { markSent(run, batch); continue; }
    if (res.status === 409) return { ok: false, closed: true, rejected };
    if (res.status !== 400) return { ok: false, closed: false, rejected, status: res.status };
    for (const one of batch) {
      const r = await api(`/api/v1/attempts/${run.id}/answers`, { method: 'PUT', body: { answers: [one] } });
      if (r.ok || r.status === 400) { markSent(run, [one]); if (!r.ok) rejected++; } else return { ok: false, closed: r.status === 409, rejected, status: r.status };
    }
  }
  for (const rep of run.reports.filter((r) => !r.done)) {
    const r = await api(`/api/v1/attempts/${run.id}/report`, { method: 'POST', body: { itemId: rep.itemId, ...(rep.note ? { note: rep.note.slice(0, TERMS.reportNote) } : {}) } });
    if (r.ok || (r.status >= 400 && r.status < 500 && r.status !== 429)) rep.done = r.ok ? 'sent' : 'refused'; else if (r.status === 429) rep.done = 'limit'; else return { ok: false, closed: false, rejected, status: r.status };
  }
  return { ok: true, closed: false, rejected };
}
