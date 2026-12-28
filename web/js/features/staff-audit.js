import { h } from '../core/dom.js';
import { band } from '../ui/band.js';
import { staffNav } from '../ui/staff-nav.js';
import { toast } from '../ui/toast.js';
import { err, say, staffApi } from '../ui/staff-kit.js';

// The audit log: who did what to what, newest first. Reasons are shown as plain text.
export default async function staffAudit({ navigate }) {
  const box = (label) => { const input = h('input', { maxlength: 80, autocomplete: 'off', spellcheck: 'false' }); return [h('label', { class: 'field' }, label, input), input]; };
  const [l1, action] = box('Action, for example hold.decided');
  const [l2, type] = box('About, for example badge');
  const [l3, subject] = box('Id of the thing');
  const rows = h('tbody');
  const msg = h('p', { role: 'status', class: 'muted' });
  const more = h('div', { class: 'actions' });
  const qs = () => new URLSearchParams(Object.entries({ action: action.value.trim(), subjectType: type.value.trim(), subjectId: subject.value.trim() }).filter(([, v]) => v));
  const go = h('button', { class: 'btn main', type: 'button', onclick: () => load() }, 'Search');
  const csv = h('button', { class: 'btn ghost', type: 'button', onclick: async () => {
    const r = await fetch(`/api/v1/staff/audit.csv?${qs()}`, { credentials: 'same-origin' }).catch(() => null);
    if (!r || !r.ok) return toast(r && r.status === 401 ? 'Your staff session ended. Sign in again.' : "Couldn't download right now.");
    const a = h('a', { href: URL.createObjectURL(await r.blob()), download: 'skillink-audit.csv' });
    a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  } }, 'Download as a spreadsheet');
  const table = h('div', { class: 'table-wrap', tabindex: '0', role: 'region', 'aria-label': 'Audit log' }, h('table', { class: 'grid audit' }, h('thead', null, h('tr', null, ['When (UTC)', 'Who', 'Action', 'About', 'Details'].map((c) => h('th', { scope: 'col' }, c)))), rows));
  const sheet = h('section', { class: 'sheet staff' }, h('h1', null, 'Audit log'), staffNav('/staff/audit'), h('div', { class: 'staff-item' }, l1, l2, l3, h('div', { class: 'actions' }, go, csv)), msg, table, more);
  async function load(cursor) {
    msg.className = 'muted'; msg.textContent = 'Loading…';
    const p = qs(); if (cursor) p.set('cursor', cursor);
    const r = await staffApi(navigate, `/api/v1/staff/audit?${p}`);
    if (!r.ok) { msg.className = 'err'; msg.textContent = r.status === 403 ? 'Only an administrator can read the audit log.' : say(r); return; }
    if (!cursor) rows.replaceChildren();
    msg.textContent = r.data.items.length || cursor ? '' : 'Nothing matches.';
    rows.append(...r.data.items.map((i) => h('tr', null, h('td', null, new Date(i.at).toISOString().replace('T', ' ').slice(0, 19)), h('td', null, i.actorRole + (i.actorId ? ` ${i.actorId}` : '')), h('td', null, i.action), h('td', null, `${i.subjectType} ${i.subjectId}`), h('td', null, JSON.stringify(i.detail)))));
    more.replaceChildren(...(r.data.next ? [h('button', { class: 'btn ghost', type: 'button', onclick: () => load(r.data.next) }, 'Show older')] : []));
  }
  load();
  return { el: h('div', null, band({ slim: true }), sheet), title: 'Audit log', chrome: false };
}
