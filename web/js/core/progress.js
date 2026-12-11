// What this device knows about one learner: the chosen career, the answers given in practice, minutes practised and a
// session in progress. All of it is local (IndexedDB), works offline, and is wiped on sign-out (shared phones).
import { clear, del, keys, kvGet, kvSet } from './db.js';
import { LOG_LIMIT } from '../shared/practice.js';

const K = { career: 'p:career', log: (s) => 'p:log:' + s, min: 'p:min', session: (s) => 'p:session:' + s, compass: 'p:compass', passport: 'p:passport' };
const DAY = 86_400_000;
export const MINUTES_KEPT_DAYS = 14;
export const ANSWER_MINUTES_CAP_MS = 120_000; // an answer left open counts for at most two minutes

const read = async (key, fallback) => {
  try {
    return (await kvGet(key)) ?? fallback;
  } catch {
    return fallback;
  }
};
const write = (key, value) => kvSet(key, value).catch(() => {});

export const getCareer = () => read(K.career, null);
export const setCareer = (id) => write(K.career, { id, at: Date.now() });
export const clearCareer = () => del('kv', K.career).catch(() => {});

export const getLog = (skillId) => read(K.log(skillId), []);
export async function addAnswer(skillId, entry) {
  const log = await getLog(skillId);
  log.push(entry);
  await write(K.log(skillId), log.slice(-LOG_LIMIT));
}

const dayKey = (t) => new Date(t).toISOString().slice(0, 10);
export async function addMinutes(at, ms) {
  const m = await read(K.min, {});
  const k = dayKey(at);
  m[k] = (m[k] ?? 0) + Math.min(Math.max(ms, 0), ANSWER_MINUTES_CAP_MS) / 60_000;
  const oldest = dayKey(at - (MINUTES_KEPT_DAYS - 1) * DAY);
  for (const d of Object.keys(m)) if (d < oldest) delete m[d];
  await write(K.min, m);
}
// The last `days` days ending today, oldest first, with zero for a day with no practice.
export async function minutesByDay(now, days) {
  const m = await read(K.min, {});
  return Array.from({ length: days }, (_, i) => {
    const day = dayKey(now - (days - 1 - i) * DAY);
    return { day, minutes: m[day] ?? 0 };
  });
}

export const getSession = (skillId) => read(K.session(skillId), null);
export const saveSession = (skillId, s) => write(K.session(skillId), s);
export const clearSession = (skillId) => del('kv', K.session(skillId)).catch(() => {});
export async function sessionsInProgress() {
  const out = [];
  for (const k of (await keys('kv').catch(() => [])) ?? []) if (String(k).startsWith('p:session:')) out.push(String(k).slice(10));
  return out;
}

// The exam in progress on this device, if its window has not closed; the exam screens write it (core/exam-store.js).
export async function getOpenExam(now = Date.now()) { const o = await read('p:x:open', null); return o && o.until > now ? o : null; }
export const getCompass = () => read(K.compass, null);
export const getPassport = () => read(K.passport, null);
export const setPassport = (p) => write(K.passport, p);
export const setCompass = (answers) => write(K.compass, answers);

// Everything this device holds about a learner. The glass-effects setting is the one thing that stays.
export async function wipeLocal() {
  try {
    for (const k of (await keys('kv')) ?? []) if (String(k).startsWith('p:')) await del('kv', k);
    await clear('outbox');
    await clear('packs');
  } catch {
    /* best effort: the account itself is already forgotten */
  }
}
