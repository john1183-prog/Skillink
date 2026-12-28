import { h } from '../core/dom.js';
import { staffApi } from '../ui/staff-kit.js';
import { band } from '../ui/band.js';
import { staffNav } from '../ui/staff-nav.js';
import { toast } from '../ui/toast.js';
import { instantiate } from '../shared/expr.js';

const KIND = { mcq: 'Multiple choice', calc: 'Calculation', predict: 'Predict the output', spot_bug: 'Spot the bug', order: 'Order the lines' };
const STATE = { in_review: 'New', overdue: 'Overdue for its review', reported: 'Reported by a learner' };
const DEFAULT_APPROVE = 'Checked the answer, the wording and the source.';
const LETTERS = 'abcdef';

// One question at a time, with its answer. A decision needs a note; Approve uses a standard one when you write none,
// so a good question clears in one click. Sending back and retiring always need your own words.
export default async function staffReview({ query, navigate }) {
  const skillId = query.get('skillId') || '';
  const root = h('div', { class: 'stack' });
  const sheet = h('section', { class: 'sheet staff' }, h('h1', null, 'Review'), staffNav('/staff/review'), root);
  const el = h('div', null, band({ slim: true }), sheet);

  async function load() {
    root.replaceChildren(h('p', { class: 'muted', role: 'status' }, 'Loading the next question…'));
    const res = await staffApi(navigate, `/api/v1/staff/review/next${skillId ? `?skillId=${encodeURIComponent(skillId)}` : ''}`);
    if (res.status === 0) return root.replaceChildren(h('p', { class: 'err', role: 'alert' }, 'No connection. Check your signal, then try again.'), h('button', { class: 'btn', type: 'button', onclick: load }, 'Try again'));
    if (!res.ok) return root.replaceChildren(h('p', { class: 'err', role: 'alert' }, res.data?.error?.message || 'Could not load the next question.'));
    const { item, remaining } = res.data;
    if (!item) {
      return root.replaceChildren(h('p', null, 'Nothing is waiting for you. Questions you wrote yourself never appear here.'),
        h('div', { class: 'actions' }, h('a', { class: 'btn', href: '/staff/import' }, 'Import questions'), h('a', { class: 'btn ghost', href: '/staff/report' }, 'Bank report')));
    }
    root.replaceChildren(card(item, remaining));
  }

  function card(item, remaining) {
    const note = h('textarea', { id: 'note', rows: '3', maxlength: '1000', placeholder: 'Your note (needed to send back or retire)' });
    const bank = h('select', { id: 'bank' }, ['practice', 'exam'].map((b) => h('option', { value: b, selected: b === item.bank ? true : null }, b === 'practice' ? 'Practice bank' : 'Exam bank')));
    const err = h('p', { class: 'err', role: 'alert' });
    const buttons = [];
    async function decide(decision) {
      const text = note.value.trim();
      if (decision !== 'approve' && text.length < 3) { err.textContent = decision === 'retire' ? 'Say why it is being retired.' : 'Say what needs to change. The author will see this.'; note.focus(); return; }
      buttons.forEach((b) => { b.disabled = true; });
      err.textContent = '';
      const res = await staffApi(navigate, `/api/v1/staff/review/${encodeURIComponent(item.id)}`, { method: 'POST', body: { decision, ...(decision === 'approve' ? { bank: bank.value } : {}), note: text || DEFAULT_APPROVE } });
      if (res.ok) {
        toast(decision === 'approve' ? 'Approved. It is live.' : decision === 'retire' ? 'Retired.' : 'Sent back to the author.');
        return load();
      }
      buttons.forEach((b) => { b.disabled = false; });
      err.textContent = res.status === 0 ? 'No connection. Your note is still here. Try again.' : res.data?.error?.message || 'That did not work. Try again.';
    }
    const mk = (label, decision, cls) => { const b = h('button', { class: `btn ${cls}`, type: 'button', onclick: () => decide(decision) }, label); buttons.push(b); return b; };

    return h('article', { class: 'qcard' },
      h('p', { class: 'muted' }, `${remaining} waiting for you`),
      h('p', { class: 'meta' }, [item.skillId, KIND[item.kind] || item.kind, `${item.bank === 'exam' ? 'Exam' : 'Practice'} bank (proposed)`, `Difficulty ${item.difficulty}`].join(' · '),
        STATE[item.state] && h('span', { class: 'tag warn' }, ` ${STATE[item.state]}`), item.aiAssisted && h('span', { class: 'tag info' }, ' AI-assisted draft')),
      body(item),
      h('h2', null, 'Why it is right'), h('p', null, item.explanation),
      h('h2', null, 'Source'), source(item.sources[0]),
      item.history.length > 0 && h('div', null, h('h2', null, 'Earlier decisions'),
        h('ul', { class: 'plain' }, item.history.map((x) => h('li', null, h('strong', null, `${x.decision.replace('_', ' ')}: `), x.note)))),
      h('div', { class: 'field' }, h('label', { for: 'bank' }, 'Bank', h('span', { class: 'muted' }, ' Practice is public on the phone, with answers. Exam stays on the server.')), bank),
      h('div', { class: 'field' }, h('label', { for: 'note' }, 'Note'), note,
        h('span', { class: 'muted' }, `Approve adds “${DEFAULT_APPROVE}” if you write nothing.`)),
      err,
      h('div', { class: 'actions' }, mk('Approve', 'approve', ''), mk('Send back', 'needs_change', 'ghost'), mk('Retire', 'retire', 'ghost danger')));
  }

  await load();
  return { el, title: 'Review', chrome: false };
}

function source(text = '') {
  let link = null;
  try { const u = new URL(text); if (u.protocol === 'https:') link = u.href; } catch { /* plain text */ }
  return link ? h('p', null, h('a', { href: link, rel: 'noopener noreferrer', target: '_blank' }, text)) : h('p', null, text);
}

function option(letter, text, right) {
  return h('li', { class: right ? 'opt-row right' : 'opt-row' }, h('span', { class: 'letter' }, letter), h('span', { class: 'grow' }, text), right && h('span', { class: 'tag good' }, '✓ right answer'));
}

function body(item) {
  const b = item.body;
  const k = item.answerKey;
  if (item.kind === 'order') {
    return h('div', null, h('p', { class: 'q' }, b.stem), h('p', { class: 'muted' }, 'Right order. Learners see the lines mixed up.'),
      h('ol', { class: 'plain' }, k.order.map((pos) => h('li', null, b.lines[pos]))));
  }
  if (item.kind === 'calc') {
    const t = { stem: b.stem, params: b.params, formula: k.formula, wrong: k.wrong, unit: b.unit, decimals: b.decimals };
    return h('div', null, h('p', { class: 'muted' }, `Formula: ${k.formula}. Wrong answers: ${k.wrong.join('; ')}. Three of its many versions:`),
      [1, 2, 3].map((seed) => { const q = instantiate(t, seed); return h('div', { class: 'sample' }, h('p', { class: 'q' }, q.stem), h('ul', { class: 'plain' }, q.options.map((o, i) => option(LETTERS[i], o, i === q.correct)))); }));
  }
  return h('div', null, h('p', { class: 'q' }, b.stem), b.code && h('pre', { class: 'code-block' }, b.code),
    h('ul', { class: 'plain' }, b.options.map((o, i) => option(LETTERS[i], o, i === k.correct))));
}
