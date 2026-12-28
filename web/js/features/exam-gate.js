// The exam gate (flow 5.2): what the exam is, whether you can start it now, and the extra-time request.
import { h } from '../core/dom.js';
import { api } from '../core/api.js';
import { loadCatalog } from '../core/catalog.js';
import { band } from '../ui/band.js';
import { loading, stateBox } from '../ui/kit.js';
import { newRun, saveRun, setOpenExam } from '../core/exam-store.js';
import { TERMS, minutesFor } from '../shared/exam.js';

const date = (t) => new Date(t).toLocaleDateString(undefined, { day: 'numeric', month: 'long', year: 'numeric' });
const WHY = {
  not_open: ['Exams for this skill are not open yet', 'We open an exam only when its question bank has been checked by a person. Keep practising meanwhile.'],
  bank_exhausted: ['You have seen almost every question', 'Questions you have already seen are never repeated, and new ones are added over time. Keep practising and come back.'],
};

export default function gate({ params, navigate }) {
  const sheet = h('section', { class: 'sheet' }, loading());
  const el = h('div', null, band({ slim: true }, h('h1', { class: 'band-title' }, 'Badge exam')), sheet);
  const skillId = params.skill;
  let dead = false;

  async function load() {
    sheet.replaceChildren(loading());
    const [{ catalog }, elig, xt] = await Promise.all([loadCatalog({ now: Date.now() }), api(`/api/v1/skills/${encodeURIComponent(skillId)}/eligibility`), api('/api/v1/me/extra-time')]);
    if (dead) return;
    const skill = catalog?.skills.find((s) => s.id === skillId);
    if (elig.status === 0) return sheet.replaceChildren(stateBox('offline', 'You are offline', 'Starting an exam needs a connection. Once it has started, losing the connection does not lose your answers.'));
    if (elig.status === 401) return sheet.replaceChildren(stateBox('empty', 'Sign in to take this exam', 'Exam results and badges belong to your account. Practice stays free without one.', h('a', { class: 'btn', href: '/signin?next=/exam/' + encodeURIComponent(skillId) }, 'Sign in'), h('a', { class: 'btn ghost', href: '/practice/' + encodeURIComponent(skillId) }, 'Practise first')));
    if (!elig.ok || !skill) return sheet.replaceChildren(stateBox('error', 'We could not find that exam', 'Check the skill and try again.', h('a', { class: 'btn ghost', href: '/exams' }, 'Back to exams')));
    paint(skill, elig.data, xt.ok ? xt.data : { percent: 0 });
  }

  function paint(skill, e, xt) {
    const practise = h('a', { class: 'btn ghost', href: '/practice/' + skillId }, 'Practise first');
    if (e.reason === 'attempt_running') return sheet.replaceChildren(h('h2', { class: 'sub' }, skill.name), h('p', null, 'You have an exam open for this skill.'), h('div', { class: 'actions' }, h('a', { class: 'btn sun', href: '/exam/run/' + e.attemptId }, 'Continue your exam')));
    if (e.reason === 'cap_reached') return sheet.replaceChildren(h('h2', { class: 'sub' }, skill.name), h('p', null, `You have used both tries for this skill in ${TERMS.capDays} days.`, e.unlocksAt ? ` You can try again on ${date(e.unlocksAt)}.` : ''), h('div', { class: 'actions' }, practise));
    if (WHY[e.reason]) return sheet.replaceChildren(h('h2', { class: 'sub' }, skill.name), h('p', { class: 'muted' }, WHY[e.reason][0] + '. ' + WHY[e.reason][1]), h('div', { class: 'actions' }, practise));
    const pct = xt.percent ?? 0;
    const paper = skill.paper ?? 10;
    const mins = (p) => minutesFor(paper, p);
    const status = h('p', { class: 'muted', 'aria-live': 'polite' }, pct ? `Extra time is on: ${pct}% more.` : 'No extra time set.');
    const xtRow = h('div', { class: 'actions' }, TERMS.extraTimeOptions.map((p) => h('button', { type: 'button', class: 'btn ghost', 'aria-pressed': String(p === pct), onclick: async (ev) => {
      const tapped = ev.currentTarget; // gone from the event once we wait
      const r = await api('/api/v1/me/extra-time', { method: 'PUT', body: { percent: p } });
      if (!r.ok) { status.textContent = 'That did not save. Try again.'; return; }
      for (const b of xtRow.children) b.setAttribute('aria-pressed', String(b === tapped));
      status.textContent = p ? `Extra time is on: ${p}% more, ${mins(p)} minutes in all.` : 'No extra time set.';
    } }, p ? `+${p}%` : 'None')));
    const start = h('button', { class: 'btn sun main-sun', onclick: async () => {
      start.disabled = true; msg.textContent = '';
      const r = await api('/api/v1/attempts', { method: 'POST', body: { skillId } });
      if (r.ok) { const run = newRun(r.data.attempt, Date.now()); await saveRun(run); await setOpenExam(run.id, skillId, run.deadlineAt + run.graceMs - run.offset); return navigate('/exam/run/' + run.id); }
      if (r.status === 409) return load();
      start.disabled = false;
      msg.textContent = r.status === 0 ? 'You are offline. Connect to start; once it has started a lost connection will not lose your answers.' : 'We could not start the exam. Try again.';
    } }, 'Start the exam');
    const msg = h('p', { class: 'note', role: 'alert' });
    sheet.replaceChildren(
      h('h2', { class: 'sub' }, skill.name),
      h('div', { class: 'fact' }, h('b', null, `${paper} questions, `), `${mins(pct)} minutes. Pass mark ${TERMS.passMark}%. You have ${e.attemptsLeft} of ${TERMS.capAttempts} tries left (the limit is ${TERMS.capAttempts} in ${TERMS.capDays} days).`),
      h('ul', { class: 'plain' },
        h('li', null, 'The timer runs on our clock from the moment you start. Leaving the screen does not pause it.'),
        h('li', null, 'Your answers save on this phone as you go and upload when there is a connection. Losing the connection does not lose them.'),
        h('li', null, 'Questions you have seen before are not repeated. You can mark questions to come back to, and review before you submit.'),
        h('li', null, 'The exam is graded by us, not on your phone.')),
      h('details', { class: 'xt' }, h('summary', null, 'Need more time?'), h('p', { class: 'muted' }, 'You can ask for extra time at any point before you start. It applies to your next exam.'), xtRow, status),
      msg,
      h('div', { class: 'actions' }, start, practise));
  }

  load();
  return { el, title: 'Badge exam', destroy: () => { dead = true; } };
}
