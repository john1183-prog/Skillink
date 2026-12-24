import { kvGet, kvSet } from './db.js';

// Usage counts (E18): a name from a short list, sent without cookies. Nothing says who, or which phone. One that cannot
// be sent waits on the phone and goes when the network is back.
const send = (name) => fetch('/api/v1/events', { method: 'POST', credentials: 'omit', keepalive: true, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name }) })
  .then((r) => r.status < 500, () => false);

const waiting = async () => (await kvGet('counts').catch(() => null)) || [];
const keep = (names) => kvSet('counts', names.slice(-20)).catch(() => {});

export async function count(name) {
  if (!(await send(name))) await keep([...(await waiting()), name]);
}

export async function sendWaiting() {
  const names = await waiting();
  if (!names.length) return;
  await keep([]);
  for (const name of names) await count(name);
}

// How long a new visitor took to answer a first practice question, counted once per phone.
export async function firstAnswer(msSinceOpen) {
  if (await kvGet('counted-first').catch(() => true)) return;
  await kvSet('counted-first', true).catch(() => {});
  await count(msSinceOpen < 90_000 ? 'first_answer_90s' : msSinceOpen < 300_000 ? 'first_answer_5m' : 'first_answer_later');
}

// At most one per page load, so a fault that repeats is counted as one person meeting it.
export function watchErrors() {
  let seen = false;
  const once = () => { if (!seen) { seen = true; count('app_error'); } };
  addEventListener('error', once);
  addEventListener('unhandledrejection', once);
}
