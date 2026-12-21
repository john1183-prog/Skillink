// The passport: every badge the person holds, how it was verified, and the two things to do with it: share it, and
// choose who can find them. The last copy is kept on the phone, so it reads offline.
import { h } from '../core/dom.js';
import { api } from '../core/api.js';
import { store } from '../core/state.js';
import { band } from '../ui/band.js';
import { errorBox, loading, offlineBox, stateTag } from '../ui/kit.js';
import { loadCatalog } from '../core/catalog.js';
import { getPassport, setPassport } from '../core/progress.js';
import { howVerified, sharable, standing, verifiedCount } from '../shared/badges.js';

export default function passport() {
  const head = h('h1', null, 'Passport');
  const sheet = h('section', { class: 'sheet' }, head);
  const el = h('div', null, band({ slim: true }), sheet);
  let dead = false;

  if (!store.get().user) {
    sheet.append(
      h('p', { class: 'muted' }, 'No verified skills yet.'),
      h('p', { style: 'margin-top:16px' }, 'Verified skills appear here after you pass a badge exam online. Each one shows how it was verified, when, and on which question-bank version, signed so an employer can check it.'),
      h('div', { class: 'actions' }, h('a', { class: 'btn', href: '/exams' }, 'Go to exams'), h('a', { class: 'btn ghost', href: '/signin?next=/passport' }, 'Sign in to keep your progress')));
    return { el, title: 'Passport' };
  }
  sheet.append(loading());

  function paint(p, names, kept) {
    const parts = [head];
    if (!p.skills.length) {
      parts.push(h('p', { class: 'muted' }, 'No verified skills yet.'),
        h('p', { style: 'margin-top:16px' }, 'Pass a badge exam and it appears here, with how it was verified and when it ends. You then choose who sees it.'),
        h('div', { class: 'actions' }, h('a', { class: 'btn', href: '/exams' }, 'Go to exams'), h('a', { class: 'btn ghost', href: '/passport/invitations' }, 'Invitations')));
    } else {
      const n = verifiedCount(p);
      parts.push(h('p', { class: 'fact' }, h('b', null, String(n)), n === 1 ? ' verified skill' : ' verified skills'),
        h('div', { class: 'rows' }, p.skills.map((s) => h('a', { class: 'big-row', href: '/badges/' + encodeURIComponent(s.badge.id) },
          h('div', { class: 'grow' }, h('b', null, names[s.skillId] ?? s.skillId), h('span', { class: 'sub-line' }, howVerified(s.badge)), h('span', { class: 'sub-line' }, standing(s.badge))),
          stateTag(s.state)))),
        h('div', { class: 'actions' },
          p.skills.some((s) => sharable(s.badge)) ? h('a', { class: 'btn sun', href: '/passport/share' }, 'Share') : null,
          h('a', { class: 'btn ghost', href: '/passport/visibility' }, 'Who can find me'),
          h('a', { class: 'btn ghost', href: '/passport/invitations' }, 'Invitations')));
    }
    if (kept) parts.push(h('p', { class: 'muted' }, 'This is what the phone last saw. Reconnect to refresh it.'));
    sheet.replaceChildren(...parts);
  }

  async function load() {
    const [cat, kept] = await Promise.all([loadCatalog().catch(() => ({})), getPassport()]);
    if (dead) return;
    const names = Object.fromEntries((cat.catalog?.skills ?? []).map((s) => [s.id, s.name]));
    if (kept) paint(kept, names, true);
    const r = await api('/api/v1/passport');
    if (dead) return;
    if (r.ok && Array.isArray(r.data?.skills)) { setPassport(r.data); return paint(r.data, names, false); }
    if (kept) return; // offline or a hiccup: the kept copy stays, marked as kept
    sheet.replaceChildren(head, r.status === 0 ? offlineBox('Your passport is not on this phone yet.') : errorBox('Your passport did not load.'));
  }
  load();
  return { el, title: 'Passport', destroy: () => { dead = true; } };
}
