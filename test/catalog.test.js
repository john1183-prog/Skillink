import test from 'node:test';
import assert from 'node:assert/strict';
import { clear } from '../web/js/core/db.js';
import { loadCatalog, loadPack } from '../web/js/core/catalog.js';

const json = (data, ok = true) => ({ ok, status: ok ? 200 : 500, headers: { get: () => 'application/json' }, json: async () => data });
const withFetch = async (fn, body) => { const old = globalThis.fetch; globalThis.fetch = fn; try { return await body(); } finally { globalThis.fetch = old; } };

test('the catalogue is kept on the device: the second load needs no network, and a first load offline says so', async () => {
  await clear('packs');
  await withFetch(async () => { throw new Error('offline'); }, async () => {
    assert.deepEqual(await loadCatalog(), { catalog: null, source: null });
  });
  await withFetch(async () => json({ skills: [], careers: [], compass: {} }), async () => {
    assert.equal((await loadCatalog()).source, 'network');
  });
  await withFetch(async () => { throw new Error('offline'); }, async () => {
    const r = await loadCatalog();
    assert.equal(r.source, 'cache');
    assert.ok(r.catalog);
  });
});

test('a practice pack younger than its age is used as it is; an older one is fetched again; offline, an old one still works and is marked stale', async () => {
  await clear('packs');
  let calls = 0;
  const pack = (version) => ({ skillId: 's', version, maxAgeSeconds: 3600, items: [] });
  const ok = (v) => async () => { calls++; return json(pack(v)); };
  await withFetch(ok('v1'), async () => {
    assert.equal((await loadPack('s', { now: 0 })).pack.version, 'v1');
    assert.equal((await loadPack('s', { now: 1000 * 60 })).pack.version, 'v1');
    assert.equal(calls, 1, 'a pack inside its age is not fetched again');
  });
  await withFetch(ok('v2'), async () => {
    const r = await loadPack('s', { now: 3_700_000 });
    assert.equal(r.pack.version, 'v2');
    assert.equal(r.stale, false);
  });
  await withFetch(async () => { throw new Error('offline'); }, async () => {
    const r = await loadPack('s', { now: 99_000_000 });
    assert.equal(r.pack.version, 'v2');
    assert.equal(r.stale, true);
    assert.deepEqual(await loadPack('other', { now: 1 }), { pack: null, source: null, stale: false });
  });
});

test('a pack that comes back broken is not kept in place of a good one', async () => {
  await clear('packs');
  await withFetch(async () => json({ skillId: 's', version: 'good', maxAgeSeconds: 3600, items: [] }), () => loadPack('s', { now: 0 }));
  await withFetch(async () => json({ nonsense: true }), async () => {
    const r = await loadPack('s', { now: 9_000_000 });
    assert.equal(r.pack.version, 'good');
    assert.equal(r.stale, true);
  });
});
