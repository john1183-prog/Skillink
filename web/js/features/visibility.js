// Who can find me: off until the person turns it on, which badges employers may see, which employers looked, and a block.
import { h } from '../core/dom.js';
import { api } from '../core/api.js';
import { band } from '../ui/band.js';
import { errorBox, loading, offlineBox, stateBox } from '../ui/kit.js';
import { loadCatalog } from '../core/catalog.js';
import { dateOf, sharable } from '../shared/badges.js';
import { toast } from '../ui/toast.js';

export default function visibility() {
  const head = h('h1', null, 'Who can find me');
  const sheet = h('section', { class: 'sheet' }, head, loading());
  const el = h('div', null, band({ slim: true }), sheet);
  let dead = false;

  function paint(v, p, views, names) {
    const usable = p.skills.filter((s) => sharable(s.badge));
    const on = h('input', { type: 'checkbox', id: 'on', checked: v.discoverable });
    const boxes = usable.map((s) => h('input', { type: 'checkbox', id: 'v-' + s.badge.id, value: s.badge.id, checked: v.shownBadgeIds.includes(s.badge.id) }));
    const msg = h('p', { class: 'err', role: 'status' });
    const save = h('button', { class: 'btn sun', type: 'button', onclick: async () => {
      save.disabled = true; msg.textContent = ''; msg.classList.remove('good-line');
      const r = await api('/api/v1/me/visibility', { method: 'PUT', body: { discoverable: on.checked, shownBadgeIds: boxes.filter((b) => b.checked).map((b) => b.value) } });
      if (dead) return;
      save.disabled = false;
      if (r.ok) { msg.textContent = on.checked ? 'Saved. Approved employers can now find you.' : 'Saved. Nobody can find you.'; msg.classList.add('good-line'); return; }
      msg.textContent = r.status === 0 ? 'You are offline. Connect and try again.' : 'That did not save. Choose from your current badges and try again.';
    } }, 'Save');
    let openReport = null;
    const seen = views.items.map((e) => {
      const btn = h('button', { class: 'btn small ghost', type: 'button', onclick: async () => {
        btn.disabled = true;
        const r = await api(e.blocked ? '/api/v1/me/blocks/' + encodeURIComponent(e.employerId) : '/api/v1/me/blocks', e.blocked ? { method: 'DELETE' } : { method: 'POST', body: { employerId: e.employerId } });
        if (dead) return;
        btn.disabled = false;
        if (!r.ok) return;
        e.blocked = !e.blocked;
        btn.textContent = e.blocked ? 'Unblock' : 'Block';
        sub.textContent = e.blocked ? `Looked on ${dateOf(e.at)} · blocked` : `Looked on ${dateOf(e.at)}`;
      } }, e.blocked ? 'Unblock' : 'Block');
      const sub = h('span', { class: 'sub-line' }, e.blocked ? `Looked on ${dateOf(e.at)} · blocked` : `Looked on ${dateOf(e.at)}`);
      const slot = h('div');
      const report = h('button', { class: 'btn small ghost', type: 'button', onclick: () => {
        if (openReport && openReport !== slot) openReport.replaceChildren();
        if (openReport === slot && slot.childNodes.length) { slot.replaceChildren(); openReport = null; return; }
        openReport = slot;
        const note = h('textarea', { id: 'report-employer-' + e.employerId, maxlength: 1000 });
        const cancel = h('button', { class: 'btn small ghost', type: 'button', onclick: () => { slot.replaceChildren(); if (openReport === slot) openReport = null; } }, 'Cancel');
        const send = h('button', { class: 'btn small', type: 'button', onclick: async () => {
          send.disabled = true;
          const r = await api('/api/v1/reports', { method: 'POST', body: { kind: 'recruiter', targetId: e.employerId, ...(note.value.trim() ? { note: note.value.trim() } : {}) } });
          if (dead) return;
          if (r.ok) { slot.replaceChildren(h('p', { class: 'muted' }, 'Thanks. A person will read your report.')); openReport = null; return; }
          send.disabled = false;
          toast(r.status === 0 ? "You're offline. Try again when you're connected." : (r.data?.error?.message || 'Could not send your report. Try again.'));
        } }, 'Send report');
        slot.replaceChildren(h('p', { class: 'muted' }, `Tell us what happened with this employer, ${e.employerName}.`), h('div', { class: 'field' }, h('label', { for: note.id }, 'What happened? (optional)'), note), h('div', { class: 'actions' }, send, cancel));
      } }, 'Report');
      return h('div', null, h('div', { class: 'link-row' }, h('div', { class: 'grow' }, h('b', null, e.employerName), sub), h('div', { class: 'row-actions' }, btn, report)), slot);
    });
    sheet.replaceChildren(...[head,
      h('p', null, 'Off until you turn it on. When it is on, approved employers can find you in a search and see only the badges you choose here. They never see your email.'),
      h('label', { class: 'check-row', for: 'on' }, on, h('span', null, 'Let approved employers find me')),
      h('h2', { class: 'sub' }, 'Badges they can see'),
      usable.length ? usable.map((s, i) => h('label', { class: 'check-row', for: boxes[i].id }, boxes[i], h('span', null, names[s.skillId] ?? s.skillId)))
        : h('p', { class: 'muted' }, 'You have no current badges yet. Pass an exam first.'),
      msg, h('div', { class: 'actions' }, save),
      h('h2', { class: 'sub' }, 'Employers who looked'),
      seen.length ? seen : h('p', { class: 'muted' }, 'No employer has looked at you yet. When one does, it shows here, and you can block it.')].flat()); // replaceChildren does not flatten lists
  }

  async function load() {
    const [v, p, w, cat] = await Promise.all([api('/api/v1/me/visibility'), api('/api/v1/passport'), api('/api/v1/me/views'), loadCatalog().catch(() => ({}))]);
    if (dead) return;
    if ([v, p, w].some((r) => r.status === 0)) return sheet.replaceChildren(head, offlineBox('This setting lives on our side, so it needs an internet connection.'));
    if (v.status === 401) return sheet.replaceChildren(head, stateBox('empty', 'Sign in first', 'This setting belongs to your account.', h('a', { class: 'btn', href: '/signin?next=/passport/visibility' }, 'Sign in')));
    if (![v, p, w].every((r) => r.ok)) return sheet.replaceChildren(head, errorBox('This did not load.'));
    paint(v.data, p.data, w.data, Object.fromEntries((cat.catalog?.skills ?? []).map((s) => [s.id, s.name])));
  }
  load();
  return { el, title: 'Who can find me', destroy: () => { dead = true; } };
}
