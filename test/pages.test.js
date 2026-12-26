import test from 'node:test';
import assert from 'node:assert/strict';
import { gzipSync } from 'node:zlib';
import { readFileSync } from 'node:fs';
import { DAY, MIN, boot, seedBank } from './helpers/exam.js';
import { SKILL, attempt, badgeOf } from './helpers/credentials.js';
import { loadContent } from '../server/content/load.js';
import { revokeBadge } from '../server/credentials/badges.js';
import { qrMatrix, qrSvg } from '../server/pages/qr.js';
import { fmtDate } from '../server/pages/html.js';
import { loadConfig } from '../server/lib/config.js';
import { shellFiles } from '../scripts/shell-list.js';

const SITE = 'https://skillink.example';
const DEAD = 'This link is no longer available. Ask for a new one.';
const CSP = "default-src 'none'; style-src 'self'; img-src 'self' data:; form-action 'self'; base-uri 'none'; frame-ancestors 'none'";
const staff = { id: 'rev1', role: 'reviewer' };

async function world({ env = { PUBLIC_URL: SITE }, skills = [SKILL] } = {}) {
  const s = await boot({ env });
  for (const k of skills) seedBank(s.app.db, k, 40, { now: s.clock.t });
  return s;
}
async function person(s, id, name, skills = [SKILL]) {
  s.user(id);
  if (name !== undefined) s.app.db.prepare('UPDATE users SET profile = ? WHERE id = ?').run(JSON.stringify({ name }), id);
  for (const k of skills) await attempt(s, s.user(id), 10, { skill: k });
  return skills.map((k) => badgeOf(s, id, k));
}
async function link(s, id, badges, days = 30) {
  const r = await s.call('POST', '/api/v1/shares', { cookie: s.user(id), body: { badgeIds: badges.map((b) => b.id), expiresInDays: days } });
  assert.equal(r.status, 201, r.text);
  return r.json.id;
}
async function get(s, path, { method = 'GET', headers = {} } = {}) {
  const res = await fetch(s.base + path, { method, headers, redirect: 'manual' });
  const buf = Buffer.from(await res.arrayBuffer());
  return { status: res.status, headers: res.headers, text: buf.toString('utf8'), buf };
}
const opens = (s) => s.app.db.prepare('SELECT COUNT(*) AS n FROM link_opens').get().n;
const metas = (html) => [...html.matchAll(/<meta\s+([^>]*?)\s*\/?>/g)].map((m) => Object.fromEntries([...m[1].matchAll(/([a-z:-]+)="([^"]*)"/g)].map((a) => [a[1], a[2]])));
const meta = (html, key) => metas(html).find((m) => m.property === key || m.name === key)?.content;
const unesc = (x) => x.replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
const ALLOWED = new Set(['html', 'head', 'meta', 'title', 'link', 'body', 'header', 'main', 'section', 'nav', 'footer', 'h1', 'h2', 'p', 'ul', 'li', 'span', 'a', 'bdi', 'time', 'strong', 'form', 'label', 'input', 'button', 'svg', 'rect', 'path', 'div', 'small']);
function assertSafeMarkup(html, label = '') {
  const names = new Set([...html.matchAll(/<\/?([a-zA-Z][a-zA-Z0-9]*)/g)].map((m) => m[1].toLowerCase()));
  for (const n of names) assert.ok(ALLOWED.has(n), `${label} unexpected tag <${n}>`);
  for (const tag of html.matchAll(/<[^>]+>/g)) { // attribute names only: text inside a quoted value is just text
    assert.ok(!/\s(on[a-z]+|style)\s*=/i.test(tag[0].replace(/"[^"]*"/g, '""')), `${label} unsafe attribute in ${tag[0].slice(0, 80)}`);
    for (const v of tag[0].matchAll(/\s(?:href|src|action)="([^"]*)"/gi)) assert.ok(!/^\s*javascript:/i.test(unesc(v[1])), `${label} script address`);
  }
  assert.ok(!/<script|<style|<iframe|<object|<embed/i.test(html), label);
}

test('a live link: the person, each skill with its state and how it was proven, a verdict, and nothing private', async () => {
  const s = await world({ skills: [SKILL, 'sql-basics'] });
  try {
    const bs = await person(s, 'ann', 'Amara Okafor', [SKILL, 'sql-basics']);
    const id = await link(s, 'ann', bs);
    const r = await get(s, `/p/${id}`);
    assert.equal(r.status, 200);
    assert.equal(r.headers.get('content-type'), 'text/html; charset=utf-8');
    for (const w of ['Amara Okafor', 'Python basics', 'SQL basics', '2 skills verified', 'Online quiz, not supervised', 'Email verified', `Valid until <time datetime="${new Date(bs[0].expires_at).toISOString().slice(0, 10)}">${fmtDate(bs[0].expires_at)}</time>`]) assert.ok(r.text.includes(w), w);
    for (const w of ['ann@example.com', bs[0].id, bs[1].id, bs[0].jws.slice(0, 40), 'skillink_sid']) assert.ok(!r.text.includes(w), `must not print ${w.slice(0, 12)}`);
    assert.ok(r.text.includes('Hiring?') && r.text.includes('href="/hire/signin"'), 'the recruiter line');
    for (const href of ['/verify/how', '/verify/limits', '/verify']) assert.ok(r.text.includes(`href="${href}"`), href);
    assert.ok(!/href="\/b\//.test(r.text), 'no link to a badge page: revoking the link must end the exposure');
    assertSafeMarkup(r.text);
  } finally { s.close(); }
});

test('headers and markup: the strict page policy, hidden from search, never cached, no script, no inline style, no cookie', async () => {
  const s = await world();
  try {
    const [b] = await person(s, 'ann', 'Amara Okafor'); const id = await link(s, 'ann', [b]);
    for (const path of [`/p/${id}`, `/p/${id}?print`, `/p/${id}?qr`, '/p/nope', '/verify', '/verify/how', '/verify/limits']) {
      const r = await get(s, path);
      assert.equal(r.headers.get('content-security-policy'), CSP, path);
      assert.equal(r.headers.get('x-robots-tag'), 'noindex, nofollow, noarchive', path);
      assert.equal(r.headers.get('referrer-policy'), 'no-referrer', path);
      assert.equal(r.headers.get('cache-control'), 'no-store', path);
      assert.equal(r.headers.get('x-content-type-options'), 'nosniff', path);
      assert.equal(r.headers.get('set-cookie'), null, path);
      assert.match(r.text, /<meta name="robots" content="noindex, nofollow">/, path);
      assert.match(r.text, /<html lang="en">/); assert.match(r.text, /<meta name="viewport" content="width=device-width, initial-scale=1">/);
      assert.match(r.text, /<link rel="stylesheet" href="\/css\/public\.css">/);
      assertSafeMarkup(r.text, path);
    }
  } finally { s.close(); }
});

test('a dead link, an unknown one and a malformed one get exactly the same page, with the same work behind it', async () => {
  const s = await world();
  try {
    const [b] = await person(s, 'ann', 'Amara Okafor');
    const expired = await link(s, 'ann', [b], 1); const revoked = await link(s, 'ann', [b], 30);
    await s.call('DELETE', `/api/v1/shares/${revoked}`, { cookie: s.user('ann') });
    s.clock.t += 2 * DAY;
    const ids = [expired, revoked, 'A'.repeat(22), 'abc', '%E0%A4%A', '%00', 'x'.repeat(5000), '..%2F..%2Fetc%2Fpasswd', '%F0%9F%98%80', 'a b', '<script>'];
    const pages = [];
    for (const id of ids) { const r = await get(s, `/p/${id}`); pages.push(r); assert.equal(r.status, 404, id); assert.ok(r.text.includes(DEAD), id); }
    for (const r of pages.slice(1)) {
      assert.equal(r.text, pages[0].text);
      for (const h of ['content-type', 'cache-control', 'content-security-policy', 'x-robots-tag', 'content-length']) assert.equal(r.headers.get(h), pages[0].headers.get(h), h);
    }
    assert.ok(!pages[0].text.includes('Amara'), 'the dead page names no one');
    const badge = await get(s, `/b/${'B'.repeat(22)}`);
    assert.equal(badge.text, pages[0].text, 'a badge page that does not exist is the same page');
    // The same statements run for a revoked link and for one that never existed.
    const run = (id) => { const seen = []; const prep = s.app.db.prepare.bind(s.app.db); s.app.db.prepare = (sql) => { seen.push(sql.replace(/\s+/g, ' ').trim()); return prep(sql); }; return get(s, `/p/${id}`).finally(() => { s.app.db.prepare = prep; }).then(() => seen); };
    assert.deepEqual(await run(revoked), await run('Z'.repeat(22)));
    assert.deepEqual(await run(expired), await run('Y'.repeat(22)));
    assert.equal(opens(s), 0, 'a dead link records no open');
  } finally { s.close(); }
});

test('opens: counted for a live link on GET, not for HEAD, previews or failed requests, and never twice for one view', async () => {
  const s = await world();
  try {
    const [b] = await person(s, 'ann', 'Amara Okafor'); const id = await link(s, 'ann', [b]);
    assert.equal(opens(s), 0);
    assert.equal((await get(s, `/p/${id}`)).status, 200); assert.equal(opens(s), 1);
    assert.equal((await get(s, `/p/${id}?print`)).status, 200); assert.equal(opens(s), 2);
    assert.equal((await get(s, `/p/${id}`, { method: 'HEAD' })).status, 200); assert.equal(opens(s), 2, 'HEAD is not an open');
    for (const ua of ['WhatsApp/2.23.20 A', 'facebookexternalhit/1.1', 'Twitterbot/1.0', 'Slackbot-LinkExpanding 1.0', 'TelegramBot (like TwitterBot)', 'LinkedInBot/1.0', 'Mozilla/5.0 (compatible; Googlebot/2.1)']) {
      assert.equal((await get(s, `/p/${id}`, { headers: { 'user-agent': ua } })).status, 200, ua);
    }
    assert.equal(opens(s), 2, 'link previews are not people');
    const mine = await s.call('GET', '/api/v1/shares', { cookie: s.user('ann') });
    assert.equal(mine.json.items.find((l) => l.id === id).opens, 2);
  } finally { s.close(); }
});

const HOSTILE = ['<script>alert(1)</script>', '"><img src=x onerror=alert(1)>', "'; DROP TABLE users; --", '</title><script>alert(2)</script>', '</bdi><a href="javascript:alert(3)">x</a>',
  'Amara \u202Eevil', 'A\u2066B\u2069C', '\u202Dx\u200Fy', '\u0000a\u0007b', 'line\r\nbreak\tTab', '&lt;b&gt; &amp; &#x3c;', '{{7*7}} ${7*7} %s %n', 'javascript:alert(1)', 'x'.repeat(100),
  'W'.repeat(60) + ' ' + 'y'.repeat(39), '😀👩🏽‍💻🇳🇬 Ọlá Ṣọlá', 'مرحبا'];
test('hostile names are text, never markup: escaped everywhere they appear, bidi controls removed, emoji and accents kept', async () => {
  const s = await world();
  try {
    const [b] = await person(s, 'ann', 'x'); const id = await link(s, 'ann', [b]);
    for (const name of HOSTILE) {
      s.app.db.prepare('UPDATE users SET profile = ? WHERE id = ?').run(JSON.stringify({ name }), 'ann');
      for (const path of [`/p/${id}`, `/p/${id}?print`, `/p/${id}?qr`]) {
        const r = await get(s, path);
        assert.equal(r.status, 200, name);
        assertSafeMarkup(r.text, JSON.stringify(name));
        assert.ok(!/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f\u202a-\u202e\u2066-\u2069\u200e\u200f\u061c]/.test(r.text), `control or bidi character left in the page for ${JSON.stringify(name)}`);
        for (const m of metas(r.text)) assert.ok(!/[<>]/.test(m.content ?? ''), 'meta content stays inside its attribute');
        const title = r.text.match(/<title>([^<]*)<\/title>/)[1];
        assert.ok(title.length < 140, title);
      }
      const shown = (await get(s, `/p/${id}`)).text;
      const clean = name.replace(/[\u202a-\u202e\u2066-\u2069\u200e\u200f]/g, '');
      if (/^[\p{L}\p{M}\p{N} 😀👩🏽‍💻🇳🇬Ọ]+$/u.test(clean) && clean.length <= 100) assert.ok(unesc(shown).includes(clean), `kept ${clean.slice(0, 20)}`);
    }
    for (const name of ['', '   ', undefined]) {
      s.app.db.prepare('UPDATE users SET profile = ? WHERE id = ?').run(JSON.stringify(name === undefined ? {} : { name }), 'ann');
      const r = await get(s, `/p/${id}`); assert.equal(r.status, 200); assert.ok(r.text.includes('Name not given'));
    }
    s.app.db.prepare('UPDATE users SET profile = ? WHERE id = ?').run(JSON.stringify({ name: 'n'.repeat(5000) }), 'ann');
    assert.ok((await get(s, `/p/${id}`)).buf.length < 20 * 1024, 'a huge stored name cannot bloat the page');
  } finally { s.close(); }
});

test('every state is told as it is: verified, expiring, expired, revoked, replaced, and could not be checked is never shown as verified', async () => {
  const s = await world({ skills: [SKILL, 'sql-basics'] });
  try {
    const [py, sql] = await person(s, 'ann', 'Amara Okafor', [SKILL, 'sql-basics']);
    s.clock.t = py.expires_at - 20 * DAY;
    const id = await link(s, 'ann', [py, sql], 30);
    let r = await get(s, `/p/${id}`);
    assert.ok(r.text.includes('Expiring soon') && r.text.includes('2 skills verified'), 'expiring still counts');
    assert.ok(r.text.includes(`Ends <time datetime="${new Date(py.expires_at).toISOString().slice(0, 10)}">`));
    s.clock.t = py.expires_at + DAY; // the link has days left, the badges do not
    r = await get(s, `/p/${id}`);
    assert.ok(r.text.includes('Expired') && r.text.includes('No current badges') && !/skills? verified/.test(r.text), 'expired');
    s.clock.t = py.expires_at - 20 * DAY;
    revokeBadge(s.ctx, { badgeId: sql.id, actor: staff, reason: 'Confirmed answer sharing.' });
    r = await get(s, `/p/${id}`);
    assert.ok(r.text.includes('Revoked') && r.text.includes('Skillink has withdrawn this badge. It no longer counts.') && r.text.includes('1 skill verified'), 'revoked');
    await attempt(s, s.user('ann'), 10); // a renewal replaces the first badge
    r = await get(s, `/p/${id}`);
    assert.ok(r.text.includes('Replaced') && r.text.includes('No current badges'), 'replaced');
  } finally { s.close(); }
});

test('a badge that fails its signature or its binding, or a status list that cannot be read, is "Could not be checked" and never "Verified"', async () => {
  const s = await world({ skills: [SKILL, 'sql-basics'] });
  try {
    const [py, sql] = await person(s, 'ann', 'Amara Okafor', [SKILL, 'sql-basics']);
    const id = await link(s, 'ann', [py, sql]);
    const unchecked = async (why) => { const r = await get(s, `/p/${id}`); assert.equal(r.status, 200, why); assert.ok(r.text.includes('Could not be checked'), why); assert.ok(!/verified skill|Verified</.test(r.text.replace('Could not be checked', '')), `${why}: nothing is called verified`); return r; };
    s.ctx.signer = null; // no usable status list
    await unchecked('no status list');
    const other = await boot(); // a signer that is not this server's key cannot make a list these keys accept
    s.ctx.signer = other.ctx.signer; other.close();
    s.ctx.statusCache = null;
    const set = s.app.db.prepare('UPDATE badges SET jws = ? WHERE id = ?');
    set.run(py.jws.slice(0, -2) + (py.jws.endsWith('AA') ? 'BB' : 'AA'), py.id); // a changed signature
    set.run(sql.jws, py.id); // another badge's token under this badge's name
    set.run(py.jws, sql.id);
    s.ctx.statusCache = null;
    const r = await get(s, `/p/${id}`);
    assert.ok(!r.text.includes('skills verified') && !r.text.includes('skill verified'));
    assert.equal((r.text.match(/Could not be checked/g) ?? []).length >= 2, true, 'both badges');
  } finally { s.close(); }
});

test('the preview tags: honest and stable, safe for a cache, absolute from PUBLIC_URL only, and none that depend on the Host header', async () => {
  const s = await world();
  try {
    const [b] = await person(s, 'ann', 'Amara Okafor'); const id = await link(s, 'ann', [b]);
    const r = await get(s, `/p/${id}`, { headers: { host: 'evil.example', 'x-forwarded-host': 'evil.example' } });
    const expect = { 'og:site_name': 'Skillink', 'og:type': 'website', 'og:title': 'Amara Okafor on Skillink', 'og:url': `${SITE}/p/${id}`, 'og:image': `${SITE}/share-preview.png`, 'og:image:width': '1200', 'og:image:height': '630', 'twitter:card': 'summary_large_image' };
    for (const [k, v] of Object.entries(expect)) assert.equal(meta(r.text, k), v, k);
    assert.ok(meta(r.text, 'og:image:alt') && meta(r.text, 'og:description') && meta(r.text, 'description'));
    assert.ok(meta(r.text, 'og:description').length <= 160 && meta(r.text, 'og:title').length <= 70);
    assert.ok(!/verified/i.test(meta(r.text, 'og:description') + meta(r.text, 'og:title') + meta(r.text, 'twitter:title') ), 'a preview is cached by others, so it never claims a state');
    assert.ok(!r.text.includes('evil.example'));
    assert.equal(meta(r.text, 'twitter:image'), `${SITE}/share-preview.png`);
    const dead = await get(s, '/p/nothing');
    assert.equal(meta(dead.text, 'og:title'), 'Skillink'); assert.equal(meta(dead.text, 'og:url'), undefined);
    assert.ok(!dead.text.includes('Amara'));
    const t = (await world({ env: {} }));
    try { const [c] = await person(t, 'bob', 'Bob'); const lid = await link(t, 'bob', [c]); const q = await get(t, `/p/${lid}`);
      assert.equal(meta(q.text, 'og:url'), undefined); assert.equal(meta(q.text, 'og:image'), undefined); assert.equal(meta(q.text, 'og:title'), 'Bob on Skillink'); } finally { t.close(); }
  } finally { s.close(); }
});

test('the preview image: a small static PNG, 1200 by 630, cacheable, served to anyone', async () => {
  const s = await world();
  try {
    const r = await get(s, '/share-preview.png');
    assert.equal(r.status, 200); assert.equal(r.headers.get('content-type'), 'image/png');
    assert.deepEqual([...r.buf.subarray(0, 8)], [137, 80, 78, 71, 13, 10, 26, 10]);
    assert.equal(r.buf.readUInt32BE(16), 1200); assert.equal(r.buf.readUInt32BE(20), 630);
    assert.ok(r.buf.length < 30 * 1024, `${r.buf.length} bytes`);
    assert.match(r.headers.get('cache-control'), /public, max-age=\d+/);
    assert.equal(r.headers.get('cross-origin-resource-policy'), 'cross-origin');
    assert.equal((await get(s, '/share-preview.png', { method: 'HEAD' })).status, 200);
    assert.equal((await get(s, '/share-preview.png', { method: 'POST' })).status, 405);
  } finally { s.close(); }
});

test('print and QR views: the QR is the link itself, drawn by the server, in the page and never from the Host header', async () => {
  const s = await world();
  try {
    const [b] = await person(s, 'ann', 'Amara Okafor'); const id = await link(s, 'ann', [b]);
    const address = `${SITE}/p/${id}`;
    const svg = qrSvg(qrMatrix(address), 'QR code for this passport');
    for (const path of [`/p/${id}`, `/p/${id}?print`, `/p/${id}?qr`]) {
      const r = await get(s, path, { headers: { host: 'evil.example' } });
      assert.ok(r.text.includes(svg), `${path} carries the QR for ${address}`);
      assert.ok(r.text.includes(address), `${path} prints the address`);
    }
    const print = await get(s, `/p/${id}?print`);
    assert.ok(/class="[^"]*\bview-print\b/.test(print.text) && print.text.includes('Amara Okafor') && print.text.includes('Python basics'));
    const qr = await get(s, `/p/${id}?qr`);
    assert.ok(/class="[^"]*\bview-qr\b/.test(qr.text) && qr.text.includes('Amara Okafor'));
    const t = await world({ env: {} });
    try { const [c] = await person(t, 'bob', 'Bob'); const lid = await link(t, 'bob', [c]); const q = await get(t, `/p/${lid}?print`);
      assert.ok(!q.text.includes('<svg class="qr"') && q.text.includes('No QR code'), 'no public address, no QR, and it says so'); } finally { t.close(); }
    const u = await world({ env: { PUBLIC_URL: 'https://' + 'h'.repeat(70) + '.example' } });
    try { const [c] = await person(u, 'cat', 'Cat'); const lid = await link(u, 'cat', [c]); assert.ok(!(await get(u, `/p/${lid}?print`)).text.includes('<svg class="qr"'), 'an address too long for the encoder gets no QR'); } finally { u.close(); }
  } finally { s.close(); }
});

test('/b/:id and /verify: the same verdicts for one badge, by id or by the signed code, and no name beside a revoked badge', async () => {
  const s = await world();
  try {
    const [b] = await person(s, 'ann', 'Amara Okafor');
    let r = await get(s, `/b/${b.id}`);
    assert.equal(r.status, 200); assert.ok(['Amara Okafor', 'Python basics', 'Verified', 'Online quiz, not supervised', 'Email verified', 'Valid until'].every((w) => r.text.includes(w)));
    assertSafeMarkup(r.text);
    let v = await get(s, '/verify');
    assert.equal(v.status, 200); assert.match(v.text, /<form [^>]*method="get" action="\/verify">/); assert.match(v.text, /<input [^>]*name="code"/);
    for (const code of [b.id, b.jws]) { v = await get(s, `/verify?code=${encodeURIComponent(code)}`); assert.equal(v.status, 200); assert.ok(v.text.includes('Python basics') && v.text.includes('Verified') && v.text.includes('Amara Okafor')); assertSafeMarkup(v.text); }
    const flipped = b.jws.slice(0, 60) + (b.jws[60] === 'A' ? 'B' : 'A') + b.jws.slice(61);
    const wrong = [flipped, b.jws.split('.').slice(0, 2).join('.'), 'x'.repeat(5000), 'hello world', '<script>alert(1)</script>', b.id.slice(0, 10)];
    const pages = [];
    for (const code of wrong) { v = await get(s, `/verify?code=${encodeURIComponent(code)}`); pages.push(v); assert.ok([400, 404].includes(v.status), code.slice(0, 20)); assert.ok(!v.text.includes('Amara'), 'no name for a code that did not check out'); assert.ok(!v.text.includes('<script>alert'), 'the input is never echoed unescaped'); assertSafeMarkup(v.text); }
    assert.equal((await get(s, `/verify?code=${'A'.repeat(22)}`)).text, (await get(s, `/verify?code=${'B'.repeat(22)}`)).text, 'two unknown ids look the same');
    revokeBadge(s.ctx, { badgeId: b.id, actor: staff, reason: 'Confirmed answer sharing.' });
    for (const path of [`/b/${b.id}`, `/verify?code=${b.id}`, `/verify?code=${encodeURIComponent(b.jws)}`]) {
      r = await get(s, path); assert.equal(r.status, 200, path);
      assert.ok(r.text.includes('Revoked') && !r.text.includes('Amara') && !r.text.includes('Verified<'), `${path}: withdrawn, and no name beside it`);
    }
    assert.equal((await get(s, '/verify?code=a&code=b&next=https://evil.example')).headers.get('location'), null);
    // A pasted link goes to that page on this site, whatever host it names.
    for (const [kind, host] of [['p', 'https://evil.example'], ['b', s.base]]) {
      r = await get(s, `/verify?code=${encodeURIComponent(`${host}/${kind}/${b.id}?print`)}`);
      assert.equal(r.status, 303); assert.equal(r.headers.get('location'), `/${kind}/${b.id}`);
    }
  } finally { s.close(); }
});

test('rate limits by address: pages and checks each have their own allowance, and the answer is a page with Retry-After', async () => {
  const s = await world();
  try {
    let last; for (let i = 0; i < 130; i++) { last = await get(s, '/p/nope'); if (last.status === 429) break; }
    assert.equal(last.status, 429); assert.ok(Number(last.headers.get('retry-after')) > 0); assert.ok(last.text.includes('Too many requests')); assertSafeMarkup(last.text);
    assert.equal(last.headers.get('content-security-policy'), CSP);
  } finally { s.close(); }
  const t = await world();
  try {
    let n = 0, got; for (; n < 60; n++) { got = await get(t, `/verify?code=${'A'.repeat(22)}`); if (got.status === 429) break; }
    assert.equal(got.status, 429); assert.ok(n >= 20 && n < 60, `the check allowance is tighter: ${n}`);
  } finally { t.close(); }
});

test('methods and paths: GET and HEAD only, no redirect anywhere, and odd paths are not-found pages, not errors', async () => {
  const s = await world();
  try {
    const [b] = await person(s, 'ann', 'Amara Okafor'); const id = await link(s, 'ann', [b]);
    for (const method of ['POST', 'PUT', 'DELETE', 'PATCH', 'OPTIONS']) {
      const r = await get(s, `/p/${id}`, { method }); assert.equal(r.status, 405, method); assert.equal(r.headers.get('allow'), 'GET, HEAD');
      assert.equal((await get(s, '/verify', { method })).status, 405);
    }
    const head = await get(s, `/p/${id}`, { method: 'HEAD' }); assert.equal(head.status, 200); assert.equal(head.buf.length, 0); assert.ok(Number(head.headers.get('content-length')) > 1000);
    for (const path of [`/p/${id}/`, `/p/${id}/extra`, '/p/', '/p', '/b/', `//evil.example/p/${id}`, `/p/${id}?redirect=https://evil.example&next=//evil.example`, '/verify?next=https://evil.example', '/verify/', '/verify/nothing', '/P/' + id]) {
      const r = await get(s, path); assert.ok(r.status < 300 || r.status >= 400, `${path} must not redirect`); assert.equal(r.headers.get('location'), null, path);
      assert.ok(![500, 502, 503].includes(r.status), path);
    }
  } finally { s.close(); }
});

test('How verification works and Honest limits: plain, true to the rulings, and free of claims the product cannot make', async () => {
  const s = await world();
  try {
    const how = await get(s, '/verify/how'); const lim = await get(s, '/verify/limits');
    assert.equal(how.status, 200); assert.equal(lim.status, 200);
    for (const w of ['/.well-known/skillink-keys.json', '/status/badges.json', 'signed', 'Revoked']) assert.ok(how.text.includes(w), `how: ${w}`);
    for (const w of ['Online quiz, not supervised', 'Email verified', 'not a degree']) assert.ok(lim.text.includes(w), `limits: ${w}`);
    const all = [how.text, lim.text, (await get(s, '/verify')).text, (await get(s, '/p/nope')).text].join('\n').toLowerCase();
    for (const banned of ['tamper-proof', 'tamperproof', 'un-gameable', 'ungameable', 'immutable', 'cheat-proof', 'cheatproof', 'foolproof', 'fraud-proof', 'unfakeable', 'guaranteed', 'guarantee ', '100%', 'blockchain']) assert.ok(!all.includes(banned), banned);
    assertSafeMarkup(how.text); assertSafeMarkup(lim.text);
  } finally { s.close(); }
});

test('weight and speed: a full passport with the QR stays under 20 KB, and the page is quick to start', async () => {
  const skills = loadContent().skills.map((k) => k.id);
  const s = await world({ skills });
  try {
    const bs = await person(s, 'ann', 'W'.repeat(60) + ' ' + 'y'.repeat(39), skills);
    const id = await link(s, 'ann', bs);
    const css = readFileSync(new URL('../web/css/public.css', import.meta.url));
    for (const path of [`/p/${id}`, `/p/${id}?print`]) {
      const r = await get(s, path);
      assert.ok(r.buf.length < 20 * 1024, `${path}: ${r.buf.length} bytes`);
      assert.ok(gzipSync(r.buf).length + gzipSync(css).length < 20 * 1024, `${path} with its stylesheet, compressed`);
    }
    const times = [];
    for (let i = 0; i < 9; i++) { const t0 = performance.now(); const res = await fetch(`${s.base}/p/${id}`); await res.arrayBuffer(); times.push(performance.now() - t0); }
    times.sort((a, b) => a - b);
    assert.ok(times[4] < 300, `median ${times[4].toFixed(0)} ms for ${skills.length} badges`);
  } finally { s.close(); }
});

test('the stylesheet is static, small and has no outside address; the app does not precache it', async () => {
  const s = await world();
  try {
    const r = await get(s, '/css/public.css');
    assert.equal(r.status, 200); assert.match(r.headers.get('content-type'), /^text\/css/);
    assert.ok(!/@import|url\(\s*['"]?(https?:|\/\/)/.test(r.text) && !/@font-face/.test(r.text));
    assert.match(r.text, /@media print/); assert.match(r.text, /prefers-reduced-motion|^(?![\s\S]*animation)/);
    assert.ok(gzipSync(r.buf).length < 3.5 * 1024, 'compressed size');
    assert.deepEqual(shellFiles(['/index.html', '/sw.js', '/css/app.css', '/css/public.css']), ['/index.html', '/css/app.css']);
  } finally { s.close(); }
});

test('PUBLIC_URL must leave room for the QR: at most 80 characters in production', () => {
  const prod = { NODE_ENV: 'production', SERVER_SECRET: 's'.repeat(40), RESEND_API_KEY: 'k', MAIL_FROM: 'Skillink <a@b.example>', SKILLINK_SIGNING_KEY: '{}' };
  assert.equal(loadConfig({ ...prod, PUBLIC_URL: 'https://' + 'a'.repeat(72) }).publicUrl.length, 80);
  assert.throws(() => loadConfig({ ...prod, PUBLIC_URL: 'https://' + 'a'.repeat(73) }), /80/);
});
