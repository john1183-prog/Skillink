import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  DEFAULT_EXPIRY_DAYS, EXPIRY_CHOICES, absoluteUrl, badgeMap, howVerified, linkLine, printPath, qrPath, shareText, sharable, standing, verifiedCount, whatsappUrl,
} from '../web/js/shared/badges.js';
import { roadmap } from '../web/js/shared/roadmap.js';
import { loadContent } from '../server/content/load.js';
import { SHARE_POLICY } from '../server/credentials/shares.js';

const DAY = 86_400_000;
const NOW = Date.UTC(2027, 0, 15, 12);
const badge = (over = {}) => ({ id: 'b1', status: 'valid', proofLevel: 'online_quiz_unsupervised', identityLevel: 'email', issuedAt: NOW - 10 * DAY, expiresAt: NOW + 300 * DAY, ...over });

test('the expiry choices all fit what the server accepts, and the default is one of them', () => {
  for (const c of EXPIRY_CHOICES) assert.ok(Number.isInteger(c.days) && c.days >= SHARE_POLICY.minDays && c.days <= SHARE_POLICY.maxDays, c.label);
  assert.ok(EXPIRY_CHOICES.some((c) => c.days === DEFAULT_EXPIRY_DAYS));
  assert.equal(new Set(EXPIRY_CHOICES.map((c) => c.days)).size, EXPIRY_CHOICES.length);
});

test('the WhatsApp link carries the whole message, however odd the address', () => {
  for (const url of ['https://skillink.example/p/AbC_-123', 'https://skillink.example/p/x?a=1&b=2#frag', 'https://skillink.example/p/ünï cødé']) {
    const text = shareText(url);
    const w = whatsappUrl(text);
    assert.ok(w.startsWith('https://wa.me/?text='));
    assert.equal(new URL(w).searchParams.get('text'), text, 'nothing lost or split by & # or spaces');
    assert.ok(!w.slice('https://wa.me/?text='.length).includes(' '));
  }
  assert.match(shareText('https://skillink.example/p/x'), /Skillink/);
});

test('a path from the server becomes a full address on this site; a full address is left alone', () => {
  assert.equal(absoluteUrl('/p/abc', 'https://skillink.example'), 'https://skillink.example/p/abc');
  assert.equal(absoluteUrl('https://skillink.example/p/abc', 'http://localhost:8080'), 'https://skillink.example/p/abc');
});

test('every badge status has a plain sentence, and only valid and expiring badges can be shared', () => {
  for (const status of ['valid', 'expiring', 'expired', 'revoked', 'superseded']) assert.ok(standing(badge({ status })).length > 20, status);
  assert.match(standing(badge({ status: 'expiring' })), /renew/i);
  assert.match(standing(badge({ status: 'expired' })), /again/i);
  assert.match(standing(badge({ status: 'revoked' })), /withdrawn/i);
  assert.deepEqual(['valid', 'expiring', 'expired', 'revoked', 'superseded'].map((status) => sharable(badge({ status }))), [true, true, false, false, false]);
  assert.equal(howVerified(badge()), 'Online quiz, not supervised · Email verified');
  assert.equal(howVerified(badge({ proofLevel: 'something_new', identityLevel: 'school_email' })), 'Online quiz · School email verified');
});

test('a link is described by when it ends and how often it was opened, never by whom', () => {
  const l = (over) => ({ id: 'l', badgeIds: ['b'], status: 'active', opens: 0, createdAt: NOW - DAY, expiresAt: NOW + 5 * DAY, ...over });
  assert.match(linkLine(l(), NOW), /^Works until .* · not opened yet$/);
  assert.match(linkLine(l({ opens: 1 }), NOW), /opened 1 time$/);
  assert.match(linkLine(l({ opens: 3 }), NOW), /opened 3 times$/);
  assert.match(linkLine(l({ status: 'revoked', opens: 2 }), NOW), /^Revoked · opened 2 times$/);
  assert.match(linkLine(l({ status: 'expired', expiresAt: NOW - DAY }), NOW), /^Ended .* · not opened yet$/);
  assert.match(linkLine(l({ expiresAt: NOW - 1 }), NOW), /^Ended /, 'a link whose end has passed reads as ended even before the list is refreshed');
});

test('the passport feeds the roadmap: a current badge makes the skill verified, an expiring one asks for renewal, a revoked one falls back to practice', () => {
  const { skills, careers } = loadContent();
  const catalog = { skills, careers: careers.map((c) => ({ ...c, preferred: c.preferred ?? [] })) };
  const passport = (status, expiresAt) => ({ skills: [{ skillId: 'python-basics', state: 'x', badge: badge({ status, expiresAt }) }], readiness: { verified: 1, total: 9 } });
  const rm = (p) => roadmap(catalog, 'data-analyst', {}, NOW, badgeMap(p));
  assert.equal(rm(passport('valid', NOW + 300 * DAY)).states['python-basics'], 'verified');
  assert.equal(rm(passport('expiring', NOW + 20 * DAY)).states['python-basics'], 'expiring');
  assert.deepEqual(rm(passport('expiring', NOW + 20 * DAY)).renew, ['python-basics']);
  assert.equal(rm(passport('expired', NOW - DAY)).states['python-basics'], 'expired');
  assert.equal(rm(passport('revoked', NOW + 300 * DAY)).states['python-basics'], 'not_started', 'a withdrawn badge counts for nothing');
  assert.equal(rm(null).states['python-basics'], 'not_started');
  assert.deepEqual(badgeMap({ skills: [{ skillId: 5, badge: badge() }, { skillId: 'a' }, null] }), {}, 'odd input gives nothing, not a crash');
  assert.equal(verifiedCount({ skills: [{ state: 'verified' }, { state: 'expiring' }, { state: 'expired' }, { state: 'revoked' }] }), 2);
});

// The service worker must leave the server's own pages and documents alone (E13), or a stale status list could hide a revoked badge
// and a share link opened on the owner's own phone would show the app shell.
function serviceWorker() {
  const src = readFileSync(new URL('../web/sw.js', import.meta.url), 'utf8').replace("'__BUILD__'", "'test'").replace('"__SHELL__"', '["/index.html"]');
  const on = {};
  const self = { location: { origin: 'https://skillink.example' }, addEventListener: (type, fn) => { on[type] = fn; }, skipWaiting() {} };
  const caches = { match: async () => undefined, open: async () => ({ put() {}, addAll() {} }), keys: async () => [] };
  new Function('self', 'caches', 'fetch', src)(self, caches, async () => ({ ok: true, clone() { return this; } }));
  return (path, { mode = 'cors', origin = 'https://skillink.example', method = 'GET' } = {}) => {
    let handled = false;
    on.fetch({ request: { method, url: origin + path, mode }, respondWith() { handled = true; } });
    return handled;
  };
}

test('the service worker never answers the API, the public documents or the public pages, and still serves the app', () => {
  const sw = serviceWorker();
  for (const path of ['/api/v1/passport', '/status/badges.json', '/.well-known/skillink-keys.json', '/p/AbC123', '/p/AbC123?print', '/b/AbC123', '/verify', '/verify?code=abc', '/verify/how', '/verify/limits', '/share-preview.png']) {
    assert.equal(sw(path), false, path);
    assert.equal(sw(path, { mode: 'navigate' }), false, path + ' (a page visit)');
  }
  for (const path of ['/', '/passport', '/passport/share', '/passport/visibility', '/badges/AbC123', '/exams', '/pricing', '/about', '/css/app.css', '/js/main.js']) {
    assert.equal(sw(path, { mode: path.startsWith('/js') || path.startsWith('/css') ? 'cors' : 'navigate' }), true, path);
  }
  assert.equal(sw('/passport', { mode: 'navigate', origin: 'https://other.example' }), false, 'other sites are not ours');
  assert.equal(sw('/passport', { mode: 'navigate', method: 'POST' }), false);
});

test('Print and QR open the public page of the same link, as paths on our own address, whatever the id holds', () => {
  assert.equal(printPath('AbC_-123'), '/p/AbC_-123?print');
  assert.equal(qrPath('AbC_-123'), '/p/AbC_-123?qr');
  assert.equal(printPath('a b/../c?x=1#y'), '/p/a%20b%2F..%2Fc%3Fx%3D1%23y?print', 'an id never changes the path or adds a query');
  assert.ok(!printPath('//evil.example').startsWith('//'));
});
