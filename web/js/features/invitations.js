import { h } from '../core/dom.js';
import { api } from '../core/api.js';
import { band } from '../ui/band.js';
import { loading, offlineBox, stateBox } from '../ui/kit.js';
import { dateOf } from '../shared/badges.js';

const EMAIL = /^[^\s@<>()[\]\\,;:"]+@[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}$/;

export default function invitations() {
  const sheet = h('section', { class: 'sheet' }, loading());
  const el = h('div', null, band({ slim: true }), sheet);
  let dead = false;
  let items = [];
  let next = null;
  let busyMore = false;

  function reply(value) {
    if (EMAIL.test(value)) return h('a', { class: 'inline', href: 'mailto:' + encodeURIComponent(value).replace('%40', '@') }, value);
    if (value.startsWith('https://')) return h('a', { class: 'inline', href: value, rel: 'noopener noreferrer', target: '_blank' }, value);
    return value;
  }

  function paint() {
    if (!items.length) return sheet.replaceChildren(
      h('h1', null, 'Invitations'),
      h('p', { class: 'muted' }, 'Skillink has not checked these offers. Never pay money to get a job.'),
      h('p', { class: 'muted' }, 'No invitations yet. When an approved employer invites you, it appears here.'));
    const blocks = items.map((item) => {
      const error = h('p', { class: 'err', role: 'alert' });
      let confirm = false;
      const actions = h('div', { class: 'actions' });
      const decline = h('button', { class: 'btn ghost', type: 'button' }, 'Say no');
      const block = h('button', { class: 'btn ghost', type: 'button' }, 'Block this employer');
      const keep = h('button', { class: 'btn ghost', type: 'button' }, 'Keep');
      const drawActions = () => {
        actions.replaceChildren();
        if (item.state !== 'sent') return;
        if (confirm) {
          block.textContent = 'Yes, block them';
          actions.append(block, keep);
        } else {
          block.textContent = 'Block this employer';
          actions.append(decline, block);
        }
      };
      const decide = async (how) => {
        const all = [decline, block, keep];
        all.forEach((b) => { b.disabled = true; }); error.textContent = '';
        const r = await api('/api/v1/invites/' + encodeURIComponent(item.id) + '/' + how, { method: 'POST' });
        if (dead) return;
        all.forEach((b) => { b.disabled = false; });
        if (!r.ok) { error.textContent = r.status === 0 ? 'You seem to be offline. Connect and try again.' : r.data?.error?.message || 'That did not work. Try again.'; return; }
        item.state = how === 'block' ? 'blocked' : 'declined';
        confirm = false;
        drawActions();
        status.textContent = item.state === 'blocked'
          ? 'You blocked this employer. They cannot find you or write to you again.'
          : 'You said no.';
        status.focus();
      };
      decline.addEventListener('click', () => decide('decline'));
      block.addEventListener('click', () => confirm ? decide('block') : (confirm = true, drawActions(), keep.focus()));
      keep.addEventListener('click', () => { confirm = false; drawActions(); block.focus(); });
      const status = h('p', { class: 'muted', role: 'status', tabindex: '-1' }, item.state === 'declined' ? 'You said no.' : item.state === 'blocked' ? 'You blocked this employer. They cannot find you or write to you again.' : '');
      drawActions();
      return h('article', { class: 'fact invite' },
        h('h2', { class: 'sub' }, item.employerName + ' invited you for: ' + item.roleTitle),
        h('p', { class: 'muted' }, dateOf(item.sentAt)),
        item.message ? h('p', { class: 'invite-message' }, item.message) : null,
        h('p', null, 'Reply to: ', reply(item.replyTo)),
        status, error, actions);
    });
    const moreError = h('p', { class: 'err', role: 'alert' });
    const more = h('button', { class: 'btn ghost', type: 'button' }, busyMore ? 'Loading…' : 'Show more');
    more.disabled = busyMore;
    more.addEventListener('click', async () => {
      if (!next || busyMore) return;
      busyMore = true; more.disabled = true; more.textContent = 'Loading…'; moreError.textContent = '';
      const r = await api('/api/v1/me/invites?cursor=' + encodeURIComponent(next));
      if (dead) return;
      busyMore = false; more.disabled = false; more.textContent = 'Show more';
      if (!r.ok) { moreError.textContent = r.status === 0 ? 'You seem to be offline. Connect and try again.' : r.data?.error?.message || 'Could not load more invitations.'; return; }
      const had = items.length;
      items.push(...r.data.items); next = r.data.next; paint();
      sheet.querySelectorAll('article [role=status]')[had]?.focus(); // the button is gone or redrawn: carry on from the first new one
    });
    sheet.replaceChildren(
      h('h1', null, 'Invitations'),
      h('p', { class: 'muted' }, 'Skillink has not checked these offers. Never pay money to get a job.'),
      ...blocks,
      ...(next ? [h('div', null, moreError, more)] : []));
  }

  async function load() {
    const r = await api('/api/v1/me/invites');
    if (dead) return;
    if (r.status === 0) return sheet.replaceChildren(h('h1', null, 'Invitations'), offlineBox('Your invitations are not kept on this phone.', 'Connect to the internet to see them.'));
    if (r.status === 401) return sheet.replaceChildren(h('h1', null, 'Invitations'), stateBox('empty', 'Sign in first', 'Invitations belong to your account.', h('a', { class: 'btn', href: '/signin?next=/passport/invitations' }, 'Sign in')));
    if (!r.ok) return sheet.replaceChildren(h('h1', null, 'Invitations'), h('p', { class: 'err', role: 'alert' }, r.data?.error?.message || 'Your invitations did not load.'));
    items = r.data.items; next = r.data.next; paint();
  }

  load();
  return { el, title: 'Invitations', destroy: () => { dead = true; } };
}
