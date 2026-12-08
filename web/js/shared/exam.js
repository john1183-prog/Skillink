// Pure helpers for the exam screens (chat 7b). Nothing here touches the network, the DOM or the clock itself, so the
// rules can be tested in Node. The server clock decides every deadline; the phone only shows it.
export const TERMS = { msPerQuestion: 120_000, graceMs: 180_000, passMark: 70, capAttempts: 2, capDays: 30, contestDays: 14, extraTimeOptions: [0, 25, 50, 100], maxAnswersPerRequest: 100, reportNote: 1000 };

export const offsetFrom = (serverNow, phoneNow) => serverNow - phoneNow;
export const phaseAt = (serverNow, deadlineAt, graceMs) => (serverNow <= deadlineAt ? 'running' : serverNow <= deadlineAt + graceMs ? 'grace' : 'over');
export function clock(ms) {
  const s = Math.max(0, Math.ceil(ms / 1000));
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), r = s % 60;
  return (h ? `${h}:${String(m).padStart(2, '0')}` : String(m)) + `:${String(r).padStart(2, '0')}`;
}
// The timer is quiet: it is announced aloud only when it crosses these marks.
export const MARKS = [600_000, 300_000, 60_000];
export const markCrossed = (prevMs, nowMs) => MARKS.find((m) => prevMs > m && nowMs <= m) ?? null;
export const spoken = (ms) => (ms >= 120_000 ? `${Math.round(ms / 60_000)} minutes left` : 'One minute left');
export const minutesFor = (questions, percent) => Math.ceil((questions * TERMS.msPerQuestion * (1 + percent / 100)) / 60_000);

export const pendingOf = (run) => Object.entries(run.answers).filter(([, a]) => a.seq > (a.sent ?? 0)).map(([itemId, a]) => ({ itemId, response: a.response, seq: a.seq, elapsedMs: a.elapsedMs, at: a.at }));
export function setAnswer(run, itemId, response, elapsedMs, at) {
  const prev = run.answers[itemId];
  run.answers[itemId] = { response, seq: (prev?.seq ?? 0) + 1, sent: prev?.sent ?? 0, elapsedMs: Math.max(0, Math.min(Math.round(elapsedMs), 3_600_000)), at };
}
export function markSent(run, batch) { for (const b of batch) { const a = run.answers[b.itemId]; if (a) a.sent = Math.max(a.sent ?? 0, b.seq); } }
// The server holds what it has acknowledged; a newer answer on the phone stays waiting to upload.
export function mergeServer(run, held) {
  for (const s of held ?? []) {
    const a = run.answers[s.itemId];
    if (!a || s.seq > a.seq) run.answers[s.itemId] = { response: s.response, seq: s.seq, sent: s.seq, elapsedMs: a?.elapsedMs ?? 0, at: a?.at ?? 0 };
    else if (s.seq === a.seq) a.sent = s.seq;
  }
  return run;
}
export const answered = (run, itemId) => Boolean(run.answers[itemId]);
export const statusOf = (run, itemId) => (run.marked.includes(itemId) ? 'marked' : answered(run, itemId) ? 'answered' : 'open');
export function counts(run) {
  const ids = run.paper.map((p) => p.itemId);
  return { total: ids.length, answered: ids.filter((i) => answered(run, i)).length, marked: ids.filter((i) => run.marked.includes(i)).length };
}
// An order answer is the lines in the order the candidate placed them, as positions of the lines as shown.
export const orderResponse = (placed, n) => (placed.length === n && new Set(placed).size === n ? { order: [...placed] } : null);
export const retryDelay = (fails) => Math.min(30_000, 2000 * 2 ** Math.max(0, fails - 1));
