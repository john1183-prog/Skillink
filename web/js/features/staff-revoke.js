import { h } from '../core/dom.js';
import { band } from '../ui/band.js';
import { staffNav } from '../ui/staff-nav.js';
import { say, staffApi } from '../ui/staff-kit.js';

// Withdrawing a badge. Paste the badge's link or id, write the reason, and confirm. The owner reads the reason on their badge (E112).
export default async function staffRevoke({ navigate }) {
  const idBox = h('input', { maxlength: 200, autocomplete: 'off', spellcheck: 'false', 'aria-describedby': 'rv-help' });
  const why = h('textarea', { rows: 3, maxlength: 1000 });
  const msg = h('p', { role: 'status' });
  const open = h('a', { class: 'inline', target: '_blank', rel: 'noopener noreferrer', hidden: true }, 'Open the badge page to check it first');
  const go = h('button', { class: 'btn ghost danger', type: 'button', disabled: true }, 'Withdraw this badge');
  let armed = false;
  const badgeId = () => { const m = /\/b\/([A-Za-z0-9_-]{6,64})/.exec(idBox.value) || /^\s*([A-Za-z0-9_-]{6,64})\s*$/.exec(idBox.value); return m ? m[1] : null; };
  const sync = () => { const id = badgeId(); go.disabled = !id || why.value.trim().length < 3; open.hidden = !id; if (id) open.href = `/b/${id}`; armed = false; go.textContent = 'Withdraw this badge'; };
  idBox.addEventListener('input', sync); why.addEventListener('input', sync);
  go.addEventListener('click', async () => {
    if (!armed) { armed = true; go.textContent = 'Tap again to withdraw it'; return; }
    go.disabled = true; msg.className = 'muted'; msg.textContent = 'Saving…';
    const r = await staffApi(navigate, `/api/v1/staff/badges/${badgeId()}/revoke`, { method: 'POST', body: { reason: why.value.trim() } });
    msg.className = r.ok ? 'good-line' : 'err';
    msg.textContent = r.ok ? 'Done. The badge page now says it was withdrawn.' : r.status === 403 ? 'Only an administrator can withdraw a badge.' : r.status === 404 ? 'No badge has that id.' : say(r);
    if (r.ok) { idBox.value = ''; why.value = ''; } sync();
  });
  const sheet = h('section', { class: 'sheet staff' }, h('h1', null, 'Withdraw a badge'), staffNav('/staff/revoke'),
    h('div', { class: 'staff-item' }, h('label', { class: 'field' }, 'The badge link or id', idBox), h('p', { id: 'rv-help', class: 'muted' }, 'For example the address of its /b/ page.'), open,
      h('label', { class: 'field' }, 'Reason (the person who owns the badge will read this)', why), h('div', { class: 'actions' }, go), msg));
  return { el: h('div', null, band({ slim: true }), sheet), title: 'Withdraw a badge', chrome: false };
}
