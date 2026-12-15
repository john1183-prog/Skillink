// The public pages (chat 9): /p/:id, /b/:id, /verify, the two information pages and the preview image. Plain GET pages with no
// script, built from the same signed badges and status list that the API uses. A dead, unknown or malformed link is one page (E7).
import { readFileSync } from 'node:fs';
import { badgeStatus } from '../../web/js/shared/states.js';
import { identityLabel, proofLabel } from '../../web/js/shared/badges.js';
import { loadContent } from '../content/load.js';
import { statusList } from '../credentials/badges.js';
import { keySet } from '../credentials/keys.js';
import { openShare } from '../credentials/shares.js';
import { verifyBadge } from '../lib/jws.js';
import { clientIp } from '../lib/http.js';
import { logError } from '../lib/log.js';
import { createLimiter } from '../lib/rate.js';
import { HOW, LIMITS, PRIVACY, TERMS, legalPagesVisible } from './copy.js';
import { cleanName, esc, layout, sendPage, shorten, timeTag } from './html.js';
import { qrMatrix, qrSvg } from './qr.js';

const ID = /^[A-Za-z0-9_-]{22}$/;
const PREVIEW = readFileSync(new URL('./share-preview.png', import.meta.url));
const ROBOT = /bot|crawl|spider|slurp|preview|whatsapp|facebookexternalhit|facebot|embedly|telegram|discord|linkedin|pinterest|slack/i;
const WORD = { valid: 'Verified', expiring: 'Expiring soon', expired: 'Expired', revoked: 'Revoked', superseded: 'Replaced', unchecked: 'Could not be checked' };
const COUNTS = new Set(['valid', 'expiring']);
const PROOF_NOTE = { online_quiz_unsupervised: 'Online quiz, not supervised: nobody watched the person take it.' };

const DEAD = layout({ title: 'Skillink', description: 'A Skillink passport link.', cls: 'pub dead',
  body: '<main class="card"><h1>Link not available</h1><p class="verdict">This link is no longer available. Ask for a new one.</p><p>If someone sent you this link, ask them to share their passport again.</p></main>' });
const plain = (title, text, cls = 'pub') => layout({ title, description: 'Skillink', cls, body: `<main class="card"><h1>${esc(title)}</h1><p class="verdict">${esc(text)}</p></main>` });

const FORM = '<form class="check" method="get" action="/verify"><label for="code">Badge code</label><input id="code" name="code" type="text" autocomplete="off" autocapitalize="off" spellcheck="false" maxlength="2048" required><button type="submit">Check</button></form>';
const skillName = (id) => loadContent().skills.find((s) => s.id === id)?.name ?? id;

function detail(state, b) {
  switch (state) {
    case 'valid': return `Valid until ${timeTag(b.expires_at)}`;
    case 'expiring': return `Ends ${timeTag(b.expires_at)}`;
    case 'expired': return `Ended ${timeTag(b.expires_at)}`;
    case 'revoked': return 'Skillink has withdrawn this badge. It no longer counts.';
    case 'superseded': return 'The holder has a newer badge for this skill.';
    default: return 'Skillink could not check this badge just now. Do not rely on it. Try again later.';
  }
}
const item = (b, state) => `<li class="b s-${state}"><span class="skill">${esc(skillName(b.skill_id))}</span><span class="tag">${WORD[state]}</span>`
  + `<span class="how">${esc(proofLabel(b.proof_level))} · ${esc(identityLabel(b.identity_level))}</span><span class="when">${detail(state, b)}</span></li>`;
function verdict(states) {
  const ok = states.filter((x) => COUNTS.has(x)).length, bad = states.filter((x) => x === 'unchecked').length;
  if (!ok && bad) return 'These badges could not be checked right now';
  const head = ok ? `${ok} ${ok === 1 ? 'skill' : 'skills'} verified` : 'No current badges';
  return bad ? `${head}. ${bad} could not be checked` : head;
}

export function createPages({ ctx, config }) {
  const limiter = createLimiter(ctx.now);
  const routes = [['/p/:id'], ['/b/:id'], ['/verify'], ['/verify/how'], ['/verify/limits'], ['/privacy'], ['/terms'], ['/share-preview.png']].map(([path]) => ({ method: 'GET', path }));

  // One badge, three questions: does the database say it counts, does its signature and the status list agree, and is it this badge's own token.
  function check(row, t, keys, list) {
    let state = badgeStatus({ expiresAt: row.expires_at, revokedAt: row.revoked_at, supersededBy: row.superseded_by }, t);
    let r;
    try { r = verifyBadge(row.jws, keys, { now: t, statusList: list }); } catch { r = { ok: false, reason: 'error' }; }
    const signed = r.ok || ['expired', 'revoked', 'status_unavailable', 'not_yet_valid'].includes(r.reason);
    if (state === 'valid' || state === 'expiring') {
      const p = r.payload;
      if (r.ok) {
        const bound = p.jti === row.id && p.vc?.credentialSubject?.achievement?.id === `skillink:skill:${row.skill_id}` && p.vc?.credentialStatus?.statusListIndex === row.seq;
        if (!bound) { state = 'unchecked'; logError('page', new Error('a badge token does not belong to its record')); }
      } else if (r.reason === 'revoked') state = 'revoked';
      else if (r.reason === 'expired') state = 'expired';
      else { state = 'unchecked'; if (r.reason !== 'status_unavailable') logError('page', new Error(`a badge failed its check: ${r.reason}`)); }
    }
    return { state, signed, listRead: r.reason !== 'status_unavailable' };
  }
  function checker() {
    let keys; try { keys = keySet(ctx); } catch { keys = new Map(); }
    let list = null; try { list = statusList(ctx).token; } catch { /* no usable list: badges come back as could not be checked */ }
    const t = ctx.now();
    return (row) => check(row, t, keys, list);
  }
  const nameOf = (userId) => { try { return cleanName(JSON.parse(ctx.db.prepare('SELECT profile FROM users WHERE id = ?').get(userId)?.profile ?? '{}').name); } catch { return ''; } };
  const who = (name) => (name ? `<h1 class="who"><bdi>${esc(name)}</bdi></h1>` : '<h1 class="who muted">Name not given</h1>');

  function passport(req, res, id, url) {
    const count = req.method === 'GET' && !ROBOT.test(String(req.headers['user-agent'] || ''));
    const live = openShare(ctx, id, { count });
    if (!live) return sendPage(req, res, 404, DEAD);
    const name = nameOf(live.userId), run = checker();
    const rows = live.badges.map((b) => ({ b, ...run(b) }));
    const address = config.publicUrl ? `${config.publicUrl}/p/${id}` : '';
    const m = address && qrMatrix(address);
    const svg = m ? qrSvg(m, 'QR code for this passport') : '';
    const view = url.searchParams.has('qr') ? 'qr' : url.searchParams.has('print') ? 'print' : '';
    const qrBox = svg ? `<section class="qrbox" aria-label="QR code"><div class="qrfig">${svg}</div><p class="addr">${esc(address)}</p></section>`
      : view ? `<p class="noqr">${address ? 'No QR code: this address is too long for one.' : 'No QR code: this server has no public address set.'}</p>` : '';
    const proofs = [...new Set(rows.map((x) => x.b.proof_level))].map((p) => PROOF_NOTE[p]).filter(Boolean);
    const og = { title: `${shorten(name || 'A Skillink passport', 55)} on Skillink`, description: 'Skills shared on Skillink. Open the link to see each badge and whether it is still current.', url: address || undefined, image: config.publicUrl ? `${config.publicUrl}/share-preview.png` : undefined };
    const body = view === 'qr'
      ? `<main class="card">${who(name)}<p class="verdict">Scan to open this passport</p>${qrBox}<p class="honest">Each badge is checked again when the page opens.</p></main>`
      : `<main class="card">${who(name)}<p class="verdict" role="status">${verdict(rows.map((x) => x.state))}</p>`
        + `<ul class="badges">${rows.map((x) => item(x.b, x.state)).join('')}</ul>`
        + `<p class="honest">${esc(proofs.join(' '))} <a href="/verify/limits">Honest limits</a></p>`
        + `<p class="rec">Hiring? <a href="/hire/signin">Sign in as a recruiter</a></p>`
        + `${view === 'print' ? '<p class="hint">To print this page or save it as a PDF, use the print option in your browser.</p>' : ''}${qrBox}`
        + `<p class="ends">This link works until ${timeTag(live.expiresAt)}.</p></main>`;
    return sendPage(req, res, 200, layout({ title: `${shorten(name || 'Passport', 100)} on Skillink`, description: og.description, og, body, cls: `pub${view ? ` view-${view}` : ''}` }));
  }

  const result = (req, res, row, shownIn) => { // one badge, with the checks that were made
    const c = checker()(row), showName = !['revoked', 'unchecked'].includes(c.state), name = showName ? nameOf(row.user_id) : '';
    const checks = `<h2>What was checked</h2><ul class="checks"><li>${c.signed ? 'Signed by Skillink' : 'The signature did not check out'}</li>`
      + `<li>${c.state === 'revoked' ? 'Withdrawn by Skillink' : c.listRead ? 'Not withdrawn by Skillink' : 'The list of withdrawn badges could not be read'}</li>`
      + `<li>${c.state === 'expired' ? 'Ended' : 'Ends'} ${timeTag(row.expires_at)}</li></ul>`;
    const body = `<main class="card">${showName ? who(name) : '<h1 class="who">Badge</h1>'}<p class="verdict" role="status">${esc(skillName(row.skill_id))}: ${WORD[c.state]}</p>`
      + `<ul class="badges">${item(row, c.state)}</ul>${checks}<p class="honest">${esc(PROOF_NOTE[row.proof_level] ?? '')} <a href="/verify/limits">Honest limits</a></p>${shownIn === 'verify' ? FORM : ''}</main>`;
    return sendPage(req, res, 200, layout({ title: 'Skillink badge', description: 'A Skillink badge and its current state.', body }));
  };
  const badgeRow = (id) => (ID.test(id) ? ctx.db.prepare('SELECT * FROM badges WHERE id = ?').get(id) : undefined);

  function verify(req, res, url) {
    const code = String(url.searchParams.get('code') ?? '').replace(/\s+/g, '');
    if (!code) return sendPage(req, res, 200, layout({ title: 'Check a badge', description: 'Check a Skillink badge by its code.',
      body: `<main class="card"><h1>Check a badge</h1><p>Paste the badge code the person gave you. It is either 22 characters long or a longer signed code.</p>${FORM}<p><a href="/verify/how">How verification works</a></p></main>` }));
    if (!limiter.allow(`verify:${clientIp(req, config)}`, config.limits.verifyIpPerMin, 60_000)) return tooMany(req, res);
    const bad = (status, text) => sendPage(req, res, status, layout({ title: 'Check a badge', description: 'Check a Skillink badge by its code.', body: `<main class="card"><h1>Check a badge</h1><p class="verdict">${esc(text)}</p>${FORM}</main>` }));
    let row;
    if (code.length <= 2048 && /^[\w-]+\.[\w-]+\.[\w-]+$/.test(code)) {
      let jti; try { jti = JSON.parse(Buffer.from(code.split('.')[1], 'base64url').toString('utf8')).jti; } catch { jti = null; }
      row = typeof jti === 'string' ? badgeRow(jti) : undefined;
      if (!row) return bad(400, 'This code did not check out. It may have been changed or copied wrongly. Ask the person for the code again.');
      if (code !== row.jws) return bad(400, 'This code did not check out. It may have been changed or copied wrongly. Ask the person for the code again.');
    } else if (ID.test(code)) {
      row = badgeRow(code);
      if (!row) return bad(404, 'We could not find a badge for this code. Check that you copied all of it.');
    } else return bad(400, 'That does not look like a badge code. Check that you copied all of it.');
    return result(req, res, row, 'verify');
  }

  function tooMany(req, res) { return sendPage(req, res, 429, plain('Too many requests', 'Too many requests. Wait a minute and try again.'), { 'Retry-After': '60' }); }

  const match = (path) => path === '/verify' || path === '/verify/how' || path === '/verify/limits' || path === '/privacy' || path === '/terms' || path === '/share-preview.png' || path.startsWith('/p/') || path.startsWith('/b/');

  async function handle(req, res, url) {
    try {
      const path = url.pathname;
      if (req.method !== 'GET' && req.method !== 'HEAD') return sendPage(req, res, 405, plain('Not allowed', 'These pages can only be read.'), { Allow: 'GET, HEAD' });
      if (path === '/share-preview.png') {
        res.writeHead(200, { 'Content-Type': 'image/png', 'Content-Length': PREVIEW.length, 'Cache-Control': 'public, max-age=86400', 'X-Content-Type-Options': 'nosniff', 'Cross-Origin-Resource-Policy': 'cross-origin' });
        return res.end(req.method === 'HEAD' ? undefined : PREVIEW);
      }
      if (!limiter.allow(`page:${clientIp(req, config)}`, config.limits.pageIpPerMin, 60_000)) return tooMany(req, res);
      if (path === '/verify') return verify(req, res, url);
      if ((path === '/privacy' || path === '/terms') && !legalPagesVisible()) return sendPage(req, res, 404, plain('Page not found', 'There is nothing at this address.'));
    if (path === '/verify/how' || path === '/verify/limits' || path === '/privacy' || path === '/terms') { const p = { '/verify/how': HOW, '/verify/limits': LIMITS, '/privacy': PRIVACY, '/terms': TERMS }[path]; return sendPage(req, res, 200, layout({ title: p.title, description: p.description, body: p.body })); }
      if (path.startsWith('/p/')) return passport(req, res, path.slice(3), url);
      const id = path.slice(3), row = badgeRow(id);
      if (!row) return sendPage(req, res, 404, DEAD);
      return result(req, res, row, 'badge');
    } catch (err) {
      logError('page', err);
      if (!res.headersSent) sendPage(req, res, 500, plain('Something went wrong', 'Something went wrong on our side. Try again in a moment.'));
      else res.end();
    }
  }
  return { routes, match, handle };
}
