// JSON fetch helper. Never throws: a network failure comes back as status 0 (offline or unreachable).
import { del, kvGet } from './db.js';

export const LOGOUT = '/api/v1/auth/logout';
export const OWED = 'signoutOwed'; // set while a sign-out has not reached the server

async function send(path, { method = 'GET', body } = {}) {
  try {
    const res = await fetch(path, {
      method,
      headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
      credentials: 'same-origin',
    });
    const isJson = (res.headers.get('content-type') || '').includes('application/json');
    const data = isJson ? await res.json().catch(() => null) : null;
    return { ok: res.ok, status: res.status, data };
  } catch {
    return { ok: false, status: 0, data: null };
  }
}

// A sign-out made with no connection leaves a live session cookie in this browser. Nothing else is sent until that
// session has ended, so the next person on a shared phone is never signed in as the last one.
export async function endOwedSignOut() {
  let owed = false;
  try { owed = Boolean(await kvGet(OWED)); } catch { /* no storage: nothing was remembered */ }
  if (!owed) return true;
  const res = await send(LOGOUT, { method: 'POST' });
  if (res.status === 0 || res.status >= 500) return false;
  try { await del('kv', OWED); } catch { /* ignore */ }
  return true;
}

export async function api(path, options) {
  if (path !== LOGOUT && !(await endOwedSignOut())) return { ok: false, status: 0, data: null };
  return send(path, options);
}
