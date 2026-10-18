import { kvGet, kvSet } from './db.js';
import { store } from './state.js';

// Glass uses backdrop blur, which is costly on cheap phones. 'auto' turns it off on low-memory
// devices, when Save-Data is on, or when the OS asks for less transparency.
export function resolveEffects(pref, env = {}) {
  if (pref === 'full' || pref === 'reduced') return pref;
  const lowMemory = typeof env.deviceMemory === 'number' && env.deviceMemory <= 2;
  return lowMemory || env.saveData || env.reducedTransparency ? 'reduced' : 'full';
}

function readEnv() {
  return {
    deviceMemory: navigator.deviceMemory,
    saveData: Boolean(navigator.connection && navigator.connection.saveData),
    reducedTransparency: matchMedia('(prefers-reduced-transparency: reduce)').matches,
  };
}

function apply() {
  document.documentElement.dataset.effects = resolveEffects(store.get().effects, readEnv());
}

export async function initEffects() {
  let pref = 'auto';
  try {
    pref = (await kvGet('effects')) || 'auto';
  } catch {
    /* keep auto */
  }
  store.set({ effects: pref });
  apply();
}

export async function setEffects(pref) {
  store.set({ effects: pref });
  apply();
  try {
    await kvSet('effects', pref);
  } catch {
    /* setting still applies for this session */
  }
}
