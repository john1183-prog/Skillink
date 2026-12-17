// One badge: how it was verified, when it ends, and what to do next (share it, or take the exam again to renew it).
import { h } from '../core/dom.js';
import { api } from '../core/api.js';
import { band } from '../ui/band.js';
import { errorBox, loading, offlineBox, stateBox, stateTag } from '../ui/kit.js';
import { loadCatalog } from '../core/catalog.js';
import { dateOf, howVerified, sharable, standing } from '../shared/badges.js';

const TAG = { valid: 'verified', expiring: 'expiring', expired: 'expired', revoked: 'revoked' };

export default function badge({ params }) {
  const sheet = h('section', { class: 'sheet' }, loading());
  const el = h('div', null, band({ slim: true }, h('h1', { class: 'band-title' }, 'Badge')), sheet);
  let dead = false;
  const back = h('a', { class: 'btn ghost', href: '/passport' }, 'Passport');

  async function load() {
    const [r, cat] = await Promise.all([api('/api/v1/badges/' + encodeURIComponent(params.id)), loadCatalog().catch(() => ({}))]);
    if (dead) return;
    if (r.status === 0) return sheet.replaceChildren(offlineBox('Your badge is kept safe on our side.'));
    if (r.status === 401) return sheet.replaceChildren(stateBox('empty', 'Sign in to see this badge', 'Badges belong to an account.', h('a', { class: 'btn', href: '/signin?next=' + encodeURIComponent(location.pathname) }, 'Sign in')));
    if (r.status === 404) return sheet.replaceChildren(stateBox('error', 'We could not find that badge', 'It may belong to another account.', back));
    if (!r.ok) return sheet.replaceChildren(errorBox('The badge did not load.'));
    const b = r.data.badge;
    const name = cat.catalog?.skills.find((s) => s.id === b.skillId)?.name ?? b.skillId;
    const renew = ['expiring', 'expired', 'revoked'].includes(b.status);
    sheet.replaceChildren(
      h('h2', { class: 'sub' }, name),
      TAG[b.status] ? stateTag(TAG[b.status]) : h('span', { class: 'tag mute' }, 'Replaced'),
      h('p', { class: 'fact' }, h('b', null, 'How it was verified. '), howVerified(b)),
      h('p', { class: 'fact' }, h('b', null, 'Passed on '), dateOf(b.issuedAt), h('b', null, '. Question bank version '), String(b.bankVersion)),
      h('p', null, standing(b)),
      ...(b.revokeReason ? [h('p', { class: 'fact' }, h('b', null, 'The reason given. '), b.revokeReason)] : []),
      h('div', { class: 'actions' },
        sharable(b) ? h('a', { class: 'btn sun', href: '/passport/share?badge=' + encodeURIComponent(b.id) }, 'Share') : null,
        renew ? h('a', { class: renew && !sharable(b) ? 'btn sun' : 'btn', href: '/exam/' + encodeURIComponent(b.skillId) }, 'Take the exam again') : null,
        back));
  }
  load();
  return { el, title: 'Badge', destroy: () => { dead = true; } };
}
