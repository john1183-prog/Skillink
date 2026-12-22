import { h } from '../core/dom.js';
import { api, apiMessage } from '../core/api.js';
import { band } from '../ui/band.js';
import { loadCatalog } from '../core/catalog.js';
import { loading, offlineBox, stateTag } from '../ui/kit.js';

const WORD = { valid: 'Verified', expiring: 'Expiring soon', expired: 'Expired', revoked: 'Revoked', superseded: 'Replaced', unchecked: 'Could not be checked' };
const TAG = { valid: 'verified', expiring: 'expiring', expired: 'expired', revoked: 'revoked' };

export default function hireShortlist() {
  const sheet = h('section', { class: 'sheet' }, loading());
  const el = h('div', null, band({ slim: true }), sheet);
  let dead = false;
  let names = {};

  function paint(items) {
    if (!items.length) return sheet.replaceChildren(
      h('h1', null, 'Your shortlist'),
      h('p', { class: 'muted' }, 'Nobody is on your shortlist yet. Open a profile and tap Add to shortlist.'),
      h('a', { class: 'btn sun', href: '/hire/people' }, 'Find people'));
    const rows = items.map((person) => {
      const err = h('p', { class: 'err', role: 'alert' });
      const remove = h('button', { class: 'btn ghost', type: 'button' }, 'Remove');
      remove.addEventListener('click', async () => {
        remove.disabled = true; err.textContent = '';
        const r = await api('/api/v1/shortlist/' + encodeURIComponent(person.handle), { method: 'DELETE' });
        if (dead) return;
        remove.disabled = false;
        if (!r.ok) { err.textContent = apiMessage(r, 'You seem to be offline. Connect and try again.', 'That did not work. Try again.'); return; }
        const at = items.indexOf(person);
        if (at !== -1) items.splice(at, 1);
        paint(items);
        // the button that was focused is gone: go to the person now in its place, or to the way to find more
        const links = sheet.querySelectorAll('.link-row b a');
        (links[Math.min(at, links.length - 1)] || sheet.querySelector('a.btn'))?.focus();
      });
      const badges = person.badges.map((b) => {
        const label = (names[b.skillId] || b.skillId) + ' · ' + (WORD[b.status] || WORD.unchecked);
        if (!TAG[b.status]) return h('span', { class: 'tag mute' }, label);
        const tag = stateTag(TAG[b.status]);
        tag.lastChild.textContent = label;
        return tag;
      });
      return h('div', { class: 'link-row' },
        h('div', { class: 'grow' },
          h('b', null, h('a', { class: 'inline', href: '/hire/people/' + encodeURIComponent(person.handle) }, person.name || 'Name not given')),
          h('div', { class: 'row-actions' }, ...badges),
          person.badges.some((b) => b.changed && b.status !== 'expiring' && b.status !== 'unchecked') ? h('p', { class: 'muted' }, 'One of these badges is not valid any more. Open the profile to see which.') : null,
          err),
        remove);
    });
    sheet.replaceChildren(h('h1', null, 'Your shortlist'), h('div', { class: 'rows' }, ...rows));
  }

  async function load() {
    const [r, cat] = await Promise.all([api('/api/v1/shortlist'), loadCatalog().catch(() => ({}))]);
    if (dead) return;
    if (r.status === 0) return sheet.replaceChildren(h('h1', null, 'Your shortlist'), offlineBox('Your shortlist is not kept on this phone.', 'Connect to the internet to see it.'));
    if (!r.ok) return sheet.replaceChildren(h('h1', null, 'Your shortlist'), h('p', { class: 'err', role: 'alert' }, apiMessage(r, 'You seem to be offline. Connect and try again.', 'Your shortlist did not load.')),
      r.data?.error?.code === 'employer_not_approved' ? h('a', { class: 'btn', href: '/hire' }, 'See where your approval stands') : '');
    names = Object.fromEntries((cat.catalog?.skills ?? []).map((s) => [s.id, s.name]));
    paint(r.data.items);
  }

  load();
  return { el, title: 'Your shortlist', destroy: () => { dead = true; } };
}
