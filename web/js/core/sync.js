import { all, del, put } from './db.js';
import { api } from './api.js';
import { store } from './state.js';

// Things done on this device wait in the outbox and upload once signed in and online.
// Each has a unique id, so a retry never creates a duplicate on the server.
export async function queue(type, payload) {
  const item = { id: crypto.randomUUID(), type, payload, at: Date.now() };
  try {
    await put('outbox', item);
  } catch {
    return;
  }
  flush();
}

let flushing = false;
export async function flush() {
  const { user, online } = store.get();
  if (flushing || !user || !online) return;
  flushing = true;
  try {
    const items = (await all('outbox')) || [];
    for (let i = 0; i < items.length; i += 50) {
      const res = await api('/api/v1/sync', { method: 'POST', body: { items: items.slice(i, i + 50) } });
      if (!res.ok) return; // keep everything and try again later
      for (const id of [...res.data.accepted, ...res.data.rejected]) await del('outbox', id);
    }
  } catch {
    /* try again next time */
  } finally {
    flushing = false;
  }
}
