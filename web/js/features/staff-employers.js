import { h } from '../core/dom.js';
import { band } from '../ui/band.js';
import { staffNav } from '../ui/staff-nav.js';
import { toast } from '../ui/toast.js';
import { ago, decisionForm, err, say, staffApi } from '../ui/staff-kit.js';

const MOVES = { pending: ['approve', 'needs_info', 'not_approved'], needs_info: ['approve', 'not_approved'], not_approved: ['approve'], approved: ['suspend'], suspended: ['reinstate'] };
const LABELS = { approve: 'Approve', needs_info: 'Ask for more information', not_approved: 'Do not approve', suspend: 'Suspend', reinstate: 'Reinstate' };
const STATES = [['pending', 'Waiting'], ['needs_info', 'Need information'], ['approved', 'Approved'], ['suspended', 'Suspended'], ['not_approved', 'Not approved']];

// Employer checks. Nobody here sees the owner's email address, only its domain. The recruiter is emailed whatever reason is written.
export default async function staffEmployers({ navigate }) {
  let state = 'pending';
  const list = h('div', null);
  const filter = h('div', { class: 'staff-tabs', role: 'tablist' });
  const sheet = h('section', { class: 'sheet staff' }, h('h1', null, 'Employers'), staffNav('/staff/employers'), filter, list);
  const card = (e, now) => {
    const site = /^https:\/\//.test(e.website || '') ? h('a', { class: 'inline', href: e.website, target: '_blank', rel: 'noopener noreferrer nofollow' }, e.website) : e.website || 'none given';
    return h('article', { class: 'staff-item' }, h('p', null, h('strong', null, e.name), ` · ${e.state.replace('_', ' ')}`), h('p', { class: 'muted' }, 'Website: ', site), h('p', { class: 'muted' }, `Hiring: ${e.hiringFor || '-'}. Role: ${e.roleTitle || '-'}. Registration number: ${e.cacNumber || 'none'}. Email domain: ${e.ownerEmailDomain}. Applied ${ago(e.createdAt, now)}.`),
      e.reason ? h('p', null, 'Last reason: ', h('q', null, e.reason)) : null,
      decisionForm({
        id: e.id, choices: MOVES[e.state] || [], labels: LABELS, needReason: (c) => c !== 'approve' && c !== 'reinstate', hint: 'Reason (the recruiter is emailed this)',
        save: async (decision, reason) => { const r = await staffApi(navigate, `/api/v1/staff/employers/${e.id}/decide`, { method: 'POST', body: { decision, reason: reason || undefined } }); return { ok: r.ok, text: r.ok ? (r.data.emailed ? 'Saved, and the recruiter was emailed.' : 'Saved, but the email did not go. Tell them yourself.') : say(r) }; },
        done: () => { toast('Decision saved.'); setTimeout(() => load(), 900); },
      }));
  };
  let latest = 0; // only the newest tab's answer may paint
  async function load() {
    const mine = ++latest;
    filter.replaceChildren(...STATES.map(([k, label]) => h('button', { class: `btn ghost${k === state ? ' on' : ''}`, type: 'button', role: 'tab', 'aria-selected': String(k === state), onclick: () => { state = k; load(); } }, label)));
    list.replaceChildren(h('p', { class: 'muted', role: 'status' }, 'Loading…'));
    const r = await staffApi(navigate, `/api/v1/staff/employers?state=${state}`);
    if (mine !== latest) return;
    if (!r.ok) return list.replaceChildren(err(r.status === 403 ? 'Only an administrator can check employers.' : say(r)));
    list.replaceChildren(...(r.data.items.length ? r.data.items.map((e) => card(e, Date.now())) : [h('p', { class: 'good-line' }, 'Nothing here.')]));
    if (r.data.next) list.append(h('p', { class: 'muted' }, 'More employers are waiting. Decide these and this list will fill again.'));
  }
  load();
  return { el: h('div', null, band({ slim: true }), sheet), title: 'Employers', chrome: false };
}
