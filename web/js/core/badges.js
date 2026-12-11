// The passport as this phone last saw it. Screens read the kept copy at once (it works offline) and the copy is refreshed
// behind them, at most once a minute. It is wiped on sign-out with everything else (progress.js).
import { api } from './api.js';
import { store } from './state.js';
import { getPassport, setPassport } from './progress.js';
import { badgeMap } from '../shared/badges.js';

let last = 0;
export async function refreshPassport() {
  const r = await api('/api/v1/passport');
  if (!r.ok || !Array.isArray(r.data?.skills)) return null;
  await setPassport(r.data);
  return r.data;
}

export async function cachedBadges(now = Date.now()) {
  if (store.get().user?.role !== 'candidate') return {};
  if (now - last > 60_000) { last = now; refreshPassport(); }
  return badgeMap(await getPassport());
}
