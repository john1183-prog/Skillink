import { LOGOUT, OWED, api } from './api.js';
import { clear, del, kvGet, kvSet } from './db.js';
import { flush } from './sync.js';
import { wipeLocal } from './progress.js';
import { store } from './state.js';
import { STAFF_ROLES, landingFor } from '../shared/roles.js';

export { landingFor };
const isStaff = (user) => Boolean(user && STAFF_ROLES.includes(user.role));

const hasProfile = (p) => Boolean(p && (p.name || p.institution || p.level));

async function setUser(user) {
  store.set({ user });
  try {
    await kvSet('user', user);
  } catch {
    /* the in-memory copy still works */
  }
}

// Staff identity is never written to the device (E29): shared computers, and a 12-hour session. A stale remembered
// account from someone else is cleared when staff sign in.
async function rememberStaff(user) {
  store.set({ user });
  try {
    await del('kv', 'user');
  } catch {
    /* nothing to clear */
  }
}

async function remember(user) {
  if (isStaff(user)) return rememberStaff(user);
  await setUser(user);
  await reconcileProfile(user);
}

async function forget() {
  store.set({ user: null, employerState: null });
  try {
    await del('kv', 'user');
  } catch {
    /* nothing to clear */
  }
}

// Details typed as a guest move to the account the first time the account has none.
// If the account already has details, it wins and the device copy is refreshed.
async function reconcileProfile(user) {
  let local = null;
  try {
    local = await kvGet('profile');
  } catch {
    /* no local copy */
  }
  if (hasProfile(local) && !hasProfile(user.profile)) {
    const res = await api('/api/v1/me', { method: 'PATCH', body: { profile: local } });
    if (res.ok) await remember(res.data.user);
  } else if (hasProfile(user.profile)) {
    try {
      await kvSet('profile', user.profile);
    } catch {
      /* ignore */
    }
  }
}

// Shows the remembered account at once (so it works offline), then confirms with the server.
// Resolves as soon as the remembered account is in the store (a fast local read), so the router can decide
// who may open a screen without waiting for the network.
export const userReady = (async () => {
  try {
    const cached = await kvGet('user');
    if (cached) store.set({ user: cached });
  } catch {
    /* start as a guest */
  }
})();

export async function loadUser() {
  await userReady;
  const res = await api('/api/v1/me');
  if (!res.ok || !res.data) return; // offline or unreachable: keep what we have
  if (res.data.user) {
    await remember(res.data.user);
    store.set({ employerState: res.data.employer ? res.data.employer.state : null });
    flush();
  } else {
    await forget(); // the session ended (signed out elsewhere, or expired)
  }
}

export async function loginWithPassword(email, password) {
  const res = await api('/api/v1/auth/login', { method: 'POST', body: { email, password } });
  if (res.ok) {
    await remember(res.data.user);
    flush();
  }
  return res;
}

// Sets or changes the password. Right after an emailed code (or for a first password) the current
// one is not needed; otherwise the server asks for it.
export async function changePassword(password, currentPassword) {
  const res = await api('/api/v1/me/password', { method: 'POST', body: { password, currentPassword } });
  if (res.ok) await setUser(res.data.user);
  return res;
}

export const requestCode = (email, door = 'student') => api('/api/v1/auth/request', { method: 'POST', body: { email, door } });

// The hidden staff door: a password, then an emailed code. Only the code step signs anyone in.
export const staffPassword = (email, password) => api('/api/v1/staff/login', { method: 'POST', body: { email, password } });

export async function staffCode(email, code) {
  const res = await api('/api/v1/staff/verify', { method: 'POST', body: { email, code } });
  if (res.ok) await rememberStaff(res.data.user);
  return res;
}

export async function verifyCode(email, code) {
  const res = await api('/api/v1/auth/verify', { method: 'POST', body: { email, code } });
  if (res.ok) {
    await remember(res.data.user);
    flush();
  }
  return res;
}

// Signing out makes this device forget who you are (account, profile, remembered email, career, practice progress and
// anything still waiting to upload), so the next person on a shared phone starts clean and cannot receive your uploads.
// What is waiting is sent first, while the session still exists; whatever could not be sent is dropped with the rest.
// An exam in progress is part of "what is waiting": its answers are uploaded first, or signing out mid-exam would lose them (chat 7d).
async function sendOpenExam() {
  try {
    const { getOpenExam, loadRun, upload } = await import('./exam-store.js');
    const open = await getOpenExam();
    const run = open ? await loadRun(open.attemptId) : null;
    if (run) await upload(run);
  } catch {
    /* nothing to send, or offline: it is dropped with the rest, as the notice above says */
  }
}

export async function signOut() {
  await sendOpenExam();
  await flush();
  // Owed until the server has heard it, even if the app is closed halfway (api.js finishes it).
  try { await kvSet(OWED, true); } catch { /* no storage: nothing outlives this page anyway */ }
  const res = await api(LOGOUT, { method: 'POST' });
  if (res.status !== 0 && res.status < 500) try { await del('kv', OWED); } catch { /* ignore */ }
  await forget();
  await wipeLocal();
  for (const key of ['profile', 'lastEmail', 'passwordPromptDismissed']) {
    try {
      await del('kv', key);
    } catch {
      /* nothing to clear */
    }
  }
}

export async function deleteAccount() {
  const res = await api('/api/v1/me', { method: 'DELETE' });
  if (!res.ok) return res;
  // Everything saved on this device goes too, except the glass-effects preference.
  try {
    const effects = await kvGet('effects');
    await clear('kv');
    await clear('outbox');
    if (effects) await kvSet('effects', effects);
  } catch {
    /* best effort */
  }
  store.set({ user: null });
  return res;
}

export async function saveProfile(profile) {
  try {
    await kvSet('profile', profile);
  } catch {
    /* still try the account */
  }
  if (!store.get().user) return { where: 'device' };
  const res = await api('/api/v1/me', { method: 'PATCH', body: { profile } });
  if (res.ok) {
    store.set({ user: res.data.user });
    try {
      await kvSet('user', res.data.user);
    } catch {
      /* ignore */
    }
    return { where: 'account' };
  }
  return { where: 'device' };
}
