// Minimal IndexedDB wrapper with an in-memory fallback when IndexedDB is unavailable
// (some private modes). Stores: kv (settings, small results), outbox (queued actions), packs (content).
const NAME = 'skillink';
const VERSION = 1;
const KEYPATH = { kv: null, outbox: 'id', packs: 'id' };
const memory = new Map();
let dbPromise = null;

function open() {
  if (!dbPromise) {
    dbPromise = new Promise((resolve) => {
      if (typeof indexedDB === 'undefined') return resolve(null);
      let req;
      try {
        req = indexedDB.open(NAME, VERSION);
      } catch {
        return resolve(null);
      }
      req.onupgradeneeded = () => {
        const db = req.result;
        for (const [name, keyPath] of Object.entries(KEYPATH)) {
          if (!db.objectStoreNames.contains(name)) db.createObjectStore(name, keyPath ? { keyPath } : undefined);
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
      req.onblocked = () => resolve(null);
    });
  }
  return dbPromise;
}

function mem(store) {
  if (!memory.has(store)) memory.set(store, new Map());
  return memory.get(store);
}

async function run(store, mode, useIdb, useMemory) {
  const db = await open();
  if (!db) return useMemory(mem(store));
  return new Promise((resolve, reject) => {
    const t = db.transaction(store, mode);
    const req = useIdb(t.objectStore(store));
    t.oncomplete = () => resolve(req.result);
    t.onerror = () => reject(t.error);
    t.onabort = () => reject(t.error);
  });
}

export const get = (store, key) => run(store, 'readonly', (s) => s.get(key), (m) => m.get(key));
export const all = (store) => run(store, 'readonly', (s) => s.getAll(), (m) => [...m.values()]);
export const keys = (store) => run(store, 'readonly', (s) => s.getAllKeys(), (m) => [...m.keys()]);
export const del = (store, key) => run(store, 'readwrite', (s) => s.delete(key), (m) => void m.delete(key));
export const put = (store, value, key) =>
  run(
    store,
    'readwrite',
    (s) => (KEYPATH[store] ? s.put(value) : s.put(value, key)),
    (m) => void m.set(KEYPATH[store] ? value[KEYPATH[store]] : key, value),
  );

export const clear = (store) => run(store, 'readwrite', (s) => s.clear(), (m) => void m.clear());

export const kvGet = (key) => get('kv', key);
export const kvSet = (key, value) => put('kv', value, key);
