import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { boot } from './helpers/exam.js';
import { CONTACT_EMAIL, PRIVACY, REVIEWED_BY_LAWYER, TERMS, legalPagesVisible } from '../server/pages/copy.js';

// Chat 10 (E114): Privacy and Terms are plain server pages like /verify/how, written from the personal-data inventory.
const inventory = readFileSync(new URL('../docs/security/personal-data.md', import.meta.url), 'utf8');

test('privacy and terms are plain pages: 200, html, a strict policy, no script, no inline style, no outside address', async () => {
  process.env.SHOW_LEGAL_DRAFTS = '1'; // a preview: production never sets it (E114)
  const s = await boot();
  try {
    for (const [path, page] of [['/privacy', PRIVACY], ['/terms', TERMS]]) {
      const res = await fetch(s.base + path);
      assert.equal(res.status, 200);
      assert.match(res.headers.get('content-type'), /text\/html/);
      assert.match(res.headers.get('content-security-policy'), /default-src 'none'/);
      const html = await res.text();
      assert.ok(html.includes(`<title>${page.title}`) || html.includes(page.title), path);
      assert.doesNotMatch(html, /<script|\sstyle=|\son[a-z]+=|https?:\/\/(?!schema)/i, `${path} has script, inline style, handlers or an outside address`);
      assert.ok(html.includes(`mailto:${CONTACT_EMAIL}`), 'a way to reach a person');
      assert.equal((await fetch(s.base + path, { method: 'POST' })).status, 405);
    }
  } finally { s.close(); delete process.env.SHOW_LEGAL_DRAFTS; }
});

test('until the lawyer has read them the pages are not served, and nothing in the app links to them (E114)', async () => {
  delete process.env.SHOW_LEGAL_DRAFTS;
  assert.equal(legalPagesVisible({}), REVIEWED_BY_LAWYER);
  assert.equal(legalPagesVisible({ SHOW_LEGAL_DRAFTS: '1' }), true);
  assert.equal(legalPagesVisible({ SHOW_LEGAL_DRAFTS: '0' }), REVIEWED_BY_LAWYER);
  const s = await boot();
  try {
    if (!REVIEWED_BY_LAWYER) for (const path of ['/privacy', '/terms']) {
      const res = await fetch(s.base + path);
      assert.equal(res.status, 404, path);
      assert.doesNotMatch(await res.text(), /We do not collect|You must be 18/, 'none of the draft text is served');
    }
  } finally { s.close(); }
  if (!REVIEWED_BY_LAWYER) for (const f of ['help', 'settings', 'about', 'home']) {
    let text = '';
    try { text = readFileSync(new URL(`../web/js/features/${f}.js`, import.meta.url), 'utf8'); } catch { continue; }
    assert.doesNotMatch(text, /['"]\/(privacy|terms)['"]/, `${f}.js links to a page that is switched off`);
  }
});

test('the draft notice shows exactly while the lawyer has not reviewed the pages', () => {
  for (const page of [PRIVACY, TERMS]) assert.equal(page.body.includes('A lawyer has not yet reviewed this page'), !REVIEWED_BY_LAWYER);
  assert.equal(REVIEWED_BY_LAWYER, false, 'P2 is open: the launch gate (chat 13) flips this only after the lawyer has read both pages');
});

test('the privacy page keeps the periods of the inventory, and says what the rest of the app does', () => {
  const periods = [['10 minutes', '10 minutes'], ['90 days', '90 days'], ['24 months', '24 months'], ['12 months', '12 months'], ['14 days', '14 days'], ['35 days', '35 days'], ['30 days', '30 days']];
  for (const [onPage, inDoc] of periods) {
    assert.ok(PRIVACY.body.includes(onPage), `the page says ${onPage}`);
    assert.ok(inventory.includes(inDoc), `the inventory says ${inDoc}`);
  }
  assert.match(PRIVACY.body, /download everything we hold about you/);
  assert.match(PRIVACY.body, /never show an email address/);
  assert.match(PRIVACY.body, /do not collect phone numbers, home addresses, government ids or photographs/);
  assert.match(inventory, /Never collected\nPhone numbers, home addresses, government ids, photographs/);
});

test('the terms page states the minimum age (D3) and links to the honest limits and the privacy page', () => {
  assert.match(TERMS.body, /18 or older/);
  assert.ok(TERMS.body.includes('href="/verify/limits"') && TERMS.body.includes('href="/privacy"'));
  assert.ok(PRIVACY.body.includes('href="/terms"'));
});
