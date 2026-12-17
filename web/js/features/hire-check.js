import { h } from '../core/dom.js';
import { api } from '../core/api.js';
import { band } from '../ui/band.js';
import { stateTag } from '../ui/kit.js';
import { dateOf } from '../shared/badges.js';

// Check a passport (chat 11): paste a link or a badge code, see what the public page shows, keep a short list of recent checks.
// The words come from the server, which asks the same checks as the public page, so this screen never says more or less than it does.
const TAG = { valid: 'verified', expiring: 'expiring', expired: 'expired', revoked: 'revoked' };

const card = (p) => h('section', { class: 'result' },
  h('h2', null, p.name || 'Name not given'),
  h('p', { role: 'status' }, p.verdict),
  h('div', { class: 'rows' }, ...p.badges.map((b) => h('div', { class: 'row' },
    h('div', { class: 'grow' }, h('div', { class: 'name' }, b.skill), h('div', { class: 'muted' }, b.how), h('div', { class: 'muted' }, b.detail)),
    TAG[b.state] ? stateTag(TAG[b.state]) : h('span', { class: 'tag mute' }, b.word)))),
  ...p.notes.map((n) => h('p', { class: 'muted' }, n)),
  h('p', null, h('a', { class: 'inline', href: '/verify/limits' }, 'Honest limits')));

export default async function hireCheck() {
  const input = h('input', { type: 'text', required: true, maxlength: 2100, autocomplete: 'off', autocapitalize: 'none', spellcheck: 'false' });
  const err = h('p', { class: 'err', role: 'alert' });
  const send = h('button', { class: 'btn sun', type: 'submit' }, 'Check');
  const out = h('div');
  const list = h('div', { class: 'rows recent' });
  const form = h('form', null, h('label', { class: 'field' }, 'Passport link or badge code', input), err, send);

  async function recent() {
    const r = await api('/api/v1/employer/checks');
    if (!r.ok) return list.replaceChildren();
    list.replaceChildren(...(r.data.items.length
      ? r.data.items.map((i) => h('div', { class: 'row' }, h('div', { class: 'grow' }, h('div', { class: 'name' }, i.candidateName || 'Name not given'),
        h('div', { class: 'muted' }, `${i.badgeCount} current ${i.badgeCount === 1 ? 'skill' : 'skills'} · ${dateOf(i.at)}`))))
      : [h('p', { class: 'muted' }, 'No checks yet.')]));
  }
  form.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    send.disabled = true; err.textContent = ''; out.replaceChildren();
    const r = await api('/api/v1/employer/checks', { method: 'POST', body: { input: input.value } });
    send.disabled = false;
    if (r.ok) { out.replaceChildren(card(r.data.passport)); recent(); return; }
    err.textContent = r.status === 0 ? 'You seem to be offline. Connect and try again.' : r.data && r.data.error ? r.data.error.message : 'That did not work. Try again.';
  });
  recent();
  return { el: h('div', null, band({ slim: true }), h('section', { class: 'sheet' },
    h('h1', null, 'Check a passport'), h('p', { class: 'muted' }, 'Paste the link or the badge code the person gave you. You see what anyone would see.'),
    form, out, h('h2', null, 'Recent checks'), list)), title: 'Check a passport' };
}
