// The catalogue (careers, skills, Compass) and the practice packs, kept on the device so every screen works offline.
// The catalogue is shown from the device first and refreshed behind the screen; a pack is trusted for the age the
// server gives it (E61), so a question reported on the server leaves a phone that is online within the hour.
import { api } from './api.js';
import { get, put } from './db.js';

const CATALOG_REFRESH_MS = 3_600_000;
const okCatalog = (d) => d && Array.isArray(d.skills) && Array.isArray(d.careers) && d.compass && typeof d.compass === 'object';
const okPack = (d) => d && Array.isArray(d.items) && typeof d.version === 'string' && Number.isFinite(d.maxAgeSeconds);
const cached = async (id) => {
  try {
    return (await get('packs', id)) ?? null;
  } catch {
    return null;
  }
};
const keep = (id, data, at) => put('packs', { id, data, at }).catch(() => {});

export async function loadCatalog({ now = Date.now() } = {}) {
  const hit = await cached('catalog');
  const refresh = async () => {
    let res = await api('/api/v1/content/catalog');
    // Not found means this copy of the site has no server: use the catalogue that shipped with the build.
    if (res.status === 404) res = await api('/catalog.json');
    if (res.ok && okCatalog(res.data)) {
      await keep('catalog', res.data, now);
      return res.data;
    }
    return null;
  };
  if (hit && okCatalog(hit.data)) {
    if (now - hit.at > CATALOG_REFRESH_MS) refresh();
    return { catalog: hit.data, source: 'cache' };
  }
  const fresh = await refresh();
  return fresh ? { catalog: fresh, source: 'network' } : { catalog: null, source: null };
}

export async function loadPack(skillId, { now = Date.now(), force = false } = {}) {
  const id = 'pack:' + skillId;
  const hit = await cached(id);
  const good = hit && okPack(hit.data) ? hit : null;
  if (good && !force && now - good.at < good.data.maxAgeSeconds * 1000) return { pack: good.data, source: 'cache', stale: false };
  const res = await api('/api/v1/content/practice/' + encodeURIComponent(skillId));
  if (res.ok && okPack(res.data)) {
    await keep(id, res.data, now);
    return { pack: res.data, source: 'network', stale: false };
  }
  return good ? { pack: good.data, source: 'cache', stale: true } : { pack: null, source: null, stale: false };
}
