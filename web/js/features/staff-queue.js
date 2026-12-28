import { h } from '../core/dom.js';
import { band } from '../ui/band.js';
import { staffNav } from '../ui/staff-nav.js';
import { toast } from '../ui/toast.js';
import { SIGNALS, ago, clock, decisionForm, err, say, staffApi } from '../ui/staff-kit.js';

const TABS = [['report', 'Reports'], ['hold', 'Holds'], ['contest', 'Contests']];
const LABELS = { retire: 'Retire the question', keep: 'Keep the question', resolved: 'Handled elsewhere', no_action: 'No action needed', expire: 'End the listing', suspend: 'Suspend the employer', release: 'Release the result: it counts as passed and the badge is issued', uphold: 'Uphold the hold: the exam counts as not passed', upheld: 'Uphold the result: the original result stands', overturned: 'Overturn the result: it counts as passed' };
const WHAT = { question: 'A practice question', result: 'A result', listing: 'A job listing', recruiter: 'A recruiter' };

// The queue: what is waiting for a person, oldest first. Clearing an item is three steps: choose, write why, save.
export default async function staffQueue({ navigate }) {
  let kind = 'report';
  let state = 'open';
  let counts = { report: 0, hold: 0, contest: 0 };
  const list = h('div', null);
  const tabs = h('div', { class: 'staff-tabs', role: 'tablist', 'aria-label': 'Queue type' });
  const views = h('div', { class: 'staff-queue-state-tabs', role: 'tablist', 'aria-label': 'Queue state' });
  const more = h('div', { class: 'actions' });
  const sheet = h('section', { class: 'sheet staff' }, h('h1', null, 'Queue'), staffNav('/staff/queue'), tabs, views, list, more);

  const paint = () => {
    tabs.replaceChildren(...TABS.map(([k, label]) => h('button', { class: `btn ghost${k === kind ? ' on' : ''}`, type: 'button', role: 'tab', 'aria-selected': String(k === kind), onclick: () => { if (kind !== k) { kind = k; cursor = null; load(); } } }, `${label} (${counts[k]})`)));
    views.replaceChildren(...[['open', 'Waiting'], ['decided', 'Decided']].map(([s, label]) => h('button', { class: `btn ghost${s === state ? ' on' : ''}`, type: 'button', role: 'tab', 'aria-selected': String(s === state), onclick: () => { if (state !== s) { state = s; cursor = null; load(); } } }, label)));
  };
  const facts = (i, now, decided = false) => {
    if (i.kind === 'report') {
      const t = i.target;
      return [h('p', null, h('strong', null, WHAT[i.reportKind]), t ? (i.reportKind === 'question' ? ` in ${t.skillId}, now ${t.state}: ` : i.reportKind === 'result' ? `: ${t.skillId}, ${t.state}` : i.reportKind === 'listing' ? `: ${t.title}, ${t.company}` : `: ${t.name} (${t.state})`) : ' (no longer there)', t && t.stem ? h('q', null, t.stem) : null),
        h('p', { class: 'muted' }, `${i.reporters} ${i.reporters === 1 ? 'person' : 'people'} reported it, first ${ago(i.at, now)}.`), i.note ? h('p', null, 'Note: ', h('q', null, i.note)) : null,
        !decided && i.youAreAuthor ? h('p', { class: 'err' }, 'You wrote this question, so someone else has to decide it.') : null];
    }
    const base = [h('p', null, h('strong', null, i.kind === 'hold' ? 'A held result' : 'A contested result'), ` in ${i.skillId}. `, i.score === null ? '' : `Score ${i.score}.`)];
    if (!decided) base.push(h('p', { class: i.late ? 'err' : 'muted' }, `Opened ${ago(i.openedAt, now)}. ${clock(i)}.`));
    if (i.kind === 'hold') return [...base, h('p', null, SIGNALS[i.signal] || i.signal), i.candidateReply ? h('p', null, 'The candidate wrote: ', h('q', null, i.candidateReply)) : h('p', { class: 'muted' }, 'No reply from the candidate yet.')];
    return [...base, h('p', null, 'The candidate wrote: ', h('q', null, i.note)), i.priorHold ? h('p', { class: 'muted' }, `Earlier hold: ${i.priorHold.decision}. ${i.priorHold.reason}`) : null];
  };
  const card = (i, now) => {
    const el = h('article', { class: 'staff-item' });
    if (state === 'decided') {
      const label = LABELS[i.decision] || i.decision;
      el.append(...facts(i, now, true).filter(Boolean), h('p', { class: 'muted' }, `Decided: ${label} · ${ago(i.decidedAt, now)}.`), ...(i.reason ? [h('p', null, 'Reason: ', h('q', null, i.reason))] : []));
      return el;
    }
    const form = i.youAreAuthor ? null : decisionForm({
      id: i.id, choices: i.choices, labels: LABELS,
      ...(i.reportKind === 'recruiter' ? { hint: 'Reason (if you suspend them, the recruiter is emailed this)' } : {}),
      save: async (decision, reason) => { const r = await staffApi(navigate, `/api/v1/staff/queue/${kind}/${i.id}/decide`, { method: 'POST', body: { decision, reason } }); return { ok: r.ok, text: !r.ok ? say(r) : r.data.emailed === false ? 'Saved, but the email did not go. Tell them yourself.' : 'Saved.' }; },
      done: () => {
        el.remove(); counts[kind] = Math.max(0, counts[kind] - 1); paint(); toast('Decision saved.');
        if (!list.querySelector('.staff-item')) { if (cursor) load(); else list.replaceChildren(h('p', { class: 'good-line' }, 'Nothing is waiting here.')); }
      },
    });
    el.append(...[...facts(i, now), form].filter(Boolean));
    return el;
  };
  let cursor = null;
  let latest = 0; // only the newest load may paint: a slow answer for another tab is dropped
  async function load(next) {
    const mine = ++latest;
    paint();
    if (!next) { cursor = null; list.replaceChildren(h('p', { class: 'muted', role: 'status' }, 'Loading…')); }
    const stateQuery = state === 'decided' ? 'state=decided' : 'state=open';
    const r = await staffApi(navigate, `/api/v1/staff/queue?kind=${kind}&${stateQuery}${next ? `&cursor=${encodeURIComponent(next)}` : ''}`);
    if (mine !== latest) return;
    if (!r.ok) return list.replaceChildren(err(say(r)));
    counts = r.data.counts; paint();
    if (!next) list.replaceChildren();
    if (!r.data.items.length && !next) list.append(h('p', { class: 'good-line' }, state === 'decided' ? 'Nothing has been decided here yet.' : 'Nothing is waiting here.'));
    list.append(...r.data.items.map((i) => card(i, r.data.now)));
    cursor = r.data.next;
    more.replaceChildren(...(cursor ? [h('button', { class: 'btn ghost', type: 'button', onclick: () => load(cursor) }, 'Show more')] : []));
  }
  load();
  return { el: h('div', null, band({ slim: true }), sheet), title: 'Queue', chrome: false };
}
