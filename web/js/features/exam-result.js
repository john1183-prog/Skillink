// The result screen: pass or not yet, what to review, a hold the candidate can reply to, and a contest within 14 days.
import { h } from '../core/dom.js';
import { api } from '../core/api.js';
import { band } from '../ui/band.js';
import { loading, stateBox } from '../ui/kit.js';
import { TERMS } from '../shared/exam.js';
import { clearOpenExam, dropRun } from '../core/exam-store.js';
import { refreshPassport } from '../core/badges.js';
import { toast } from '../ui/toast.js';

const date = (t) => new Date(t).toLocaleDateString(undefined, { day: 'numeric', month: 'long', year: 'numeric' });
// The staff's two choices (server/exam/engine.js): 'upheld' keeps the original result, 'overturned' changes it to a pass.
const OUTCOME = { upheld: 'A person looked again and the result stands.', overturned: 'A person looked again and changed the result: you passed.' };
const ERR = { not_final: 'This result is not final yet.', contest_window_closed: `The ${TERMS.contestDays} days to ask for another look are over.`, already_contested: 'You have already asked for another look.', bad_note: 'Write what you want a person to look at, up to 1000 characters.', no_open_hold: 'There is nothing waiting for a reply.' };

function noteForm({ label, action, done, send }) {
  const ta = h('textarea', { id: 'n-' + action, maxlength: TERMS.reportNote, required: true });
  const msg = h('p', { class: 'note', role: 'alert' });
  const go = h('button', { class: 'btn sun', type: 'button', onclick: async () => {
    if (!ta.value.trim()) { msg.textContent = 'Write a few words first.'; return; }
    go.disabled = true; msg.textContent = '';
    const r = await api(`/api/v1/attempts/${send.id}/${action}`, { method: 'POST', body: { note: ta.value.trim() } });
    if (r.ok) return done();
    go.disabled = false;
    msg.textContent = r.status === 0 ? 'You are offline. Your words are still here; send when you are back online.' : ERR[r.data?.error?.code] ?? 'That did not send. Try again.';
  } }, 'Send');
  return h('div', { class: 'field' }, h('label', { for: ta.id }, label), ta, msg, h('div', { class: 'actions' }, go));
}

function resultReport(id) {
  const summary = h('summary', null, 'Something went wrong with this exam?');
  const ta = h('textarea', { id: 'result-report-note', maxlength: TERMS.reportNote });
  const details = h('details', { class: 'xt' }, summary,
    h('p', { class: 'muted' }, 'This is for problems with the exam itself, like a broken question or a page that did not work. It does not change your result.'),
    h('div', { class: 'field' }, h('label', { for: ta.id }, 'What went wrong? (optional)'), ta),
    h('div', { class: 'actions' }, h('button', { class: 'btn sun', type: 'button', onclick: async (event) => {
      const send = event.currentTarget;
      send.disabled = true;
      const note = ta.value.trim();
      const r = await api('/api/v1/reports', { method: 'POST', body: { kind: 'result', targetId: id, ...(note ? { note } : {}) } });
      if (r.ok) return details.replaceChildren(summary, h('p', { class: 'muted' }, 'Thanks. A person will read your report.'));
      send.disabled = false;
      toast(r.status === 0 ? "You're offline. Try again when you're connected." : (r.data?.error?.message || 'Could not send your report. Try again.'));
    } }, 'Send report')));
  return details;
}

export default function result({ params }) {
  const id = params.id;
  const sheet = h('section', { class: 'sheet' }, loading());
  const el = h('div', null, band({ slim: true }, h('h1', { class: 'band-title' }, 'Exam result')), sheet);
  let dead = false;
  const home = h('a', { class: 'btn ghost', href: '/' }, 'Home');

  async function load() {
    const r = await api(`/api/v1/attempts/${id}/result`);
    if (dead) return;
    if (r.status === 0) return sheet.replaceChildren(stateBox('offline', 'You are offline', 'Your result is kept safe on our side. Reconnect to see it.'));
    if (r.status === 404) return sheet.replaceChildren(stateBox('error', 'We could not find that exam', 'It may belong to another account.', home));
    if (r.status === 409) return sheet.replaceChildren(h('p', null, 'This exam is still open.'), h('div', { class: 'actions' }, h('a', { class: 'btn sun', href: '/exam/run/' + id }, 'Go back to the exam')));
    if (r.status === 401) return sheet.replaceChildren(stateBox('empty', 'Sign in to see your result', 'Results belong to your account.', h('a', { class: 'btn', href: '/signin?next=/exam/result/' + id }, 'Sign in')));
    if (!r.ok) return sheet.replaceChildren(stateBox('error', 'That did not work', 'Try again in a moment.', h('button', { class: 'btn ghost', onclick: load }, 'Try again')));
    clearOpenExam(); dropRun(id); // it is over: nothing of it needs to stay on this phone
    paint(r.data);
  }

  function paint(d) {
    const parts = [];
    if (d.hold) {
      parts.push(h('h2', { class: 'sub' }, 'A person is checking your exam'), h('p', null, 'Something about this attempt needs a person to look before we show a score, for example answering very fast. This is not a verdict. You do not have to do anything, and you can tell the reviewer anything that helps.'));
      parts.push(d.hold.replied ? h('p', { class: 'good-line' }, 'Your reply was sent. We will show the result when the check is done.') : noteForm({ label: 'Anything you want the reviewer to know?', action: 'hold-reply', send: { id }, done: load }));
    } else if (d.passed === undefined) {
      parts.push(h('h2', { class: 'sub' }, 'Your result is being prepared'), h('p', { class: 'muted' }, 'This usually takes a moment.'), h('div', { class: 'actions' }, h('button', { class: 'btn ghost', onclick: load }, 'Check again')));
    } else if (d.passed) {
      parts.push(h('h2', { class: 'sub' }, 'You passed'), h('p', { class: 'fact' }, h('b', null, `${d.score}%`), ` Pass mark is ${TERMS.passMark}%.`));
      if (d.badgeId) {
        refreshPassport(); // so Home and the roadmap show the skill as verified at once
        parts.push(h('p', { class: 'good-line' }, 'Your badge is ready.'), h('div', { class: 'actions' },
          h('a', { class: 'btn sun', href: '/passport/share?badge=' + encodeURIComponent(d.badgeId) }, 'Share'),
          h('a', { class: 'btn ghost', href: '/badges/' + encodeURIComponent(d.badgeId) }, 'See your badge')));
      } else parts.push(h('p', { class: 'muted' }, 'Your badge is being made. It will be in your Passport in a moment.'), h('div', { class: 'actions' }, h('a', { class: 'btn', href: '/passport' }, 'Passport')));
    } else {
      parts.push(h('h2', { class: 'sub' }, d.notCounted ? 'Not counted' : 'Not yet'), h('p', { class: 'fact' }, h('b', null, `${d.score}%`), ` Pass mark is ${TERMS.passMark}%.`));
      if (d.notCounted) parts.push(h('p', null, 'A person checked this attempt and decided that it does not count.'));
      if (d.topicsToReview?.length) parts.push(h('h3', { class: 'sub' }, 'Worth another look'), h('ul', { class: 'plain' }, d.topicsToReview.map((t) => h('li', null, t))));
      if (d.nextAttemptAt) parts.push(h('p', null, `You can try again on ${date(d.nextAttemptAt)}.`));
    }
    if (d.contest) parts.push(h('p', { class: 'note' }, d.contest.outcome ? OUTCOME[d.contest.outcome] ?? 'A person has decided.' : 'A person is looking again at your result.'));
    else if (d.contestUntil) {
      const box = h('div');
      parts.push(h('details', { class: 'xt' }, h('summary', null, 'Think this result is wrong?'), h('p', { class: 'muted' }, `You can ask a person to look again until ${date(d.contestUntil)}.`), box));
      box.append(noteForm({ label: 'What should they look at?', action: 'contest', send: { id }, done: load }));
    }
    parts.push(resultReport(id));
    parts.push(h('div', { class: 'actions' }, d.passed === false || d.passed === undefined ? h('a', { class: 'btn ghost', href: '/exams' }, 'Exams') : null, home));
    sheet.replaceChildren(...parts);
  }

  load();
  return { el, title: 'Exam result', destroy: () => { dead = true; } };
}
