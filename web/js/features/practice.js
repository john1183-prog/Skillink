import { h, fromHTML } from '../core/dom.js';
import { kvGet, kvSet, del } from '../core/db.js';
import { queue } from '../core/sync.js';
import { practiceSample } from '../data/sample.js';

// Offline practice runner. Answers live on the device and are graded here, which is fine
// because practice never awards a badge. Badge exams are graded by the server.
export default async function practice({ params }) {
  const exam = params.id === practiceSample.id ? practiceSample : null;
  if (!exam) {
    return {
      el: h('section', { class: 'sheet' },
        h('h1', null, 'Practice not found'),
        h('div', { class: 'actions' }, h('a', { class: 'btn', href: '/exams' }, 'Back to exams'))),
      title: 'Not found',
    };
  }

  const qs = exam.questions;
  const progressKey = 'practice-progress:' + exam.id;
  let i = 0;
  let answers = [];
  // Never lose work: pick up where the person left off if they closed the app mid-quiz.
  try {
    const saved = await kvGet(progressKey);
    if (saved && Array.isArray(saved.answers)) {
      answers = saved.answers.slice(0, qs.length);
      i = Math.min(Math.max(saved.i | 0, 0), qs.length - 1);
    }
  } catch {
    /* start fresh */
  }
  const saveProgress = () => kvSet(progressKey, { i, answers }).catch(() => {});

  const bar = h('div', { class: 'exam-bar glass' },
    h('div', null, h('div', { class: 'bar-title' }, exam.title), h('div', { class: 'bar-sub' }, 'Practice · works offline')),
    h('span', { class: 'bar-end' }, 'No badge'));
  const sheet = h('section', { class: 'sheet' });
  const foot = h('div', { class: 'exam-foot glass' });
  const el = h('div', { class: 'exam' }, bar, sheet, foot);

  const meter = (n) => h('div', { class: 'meter' }, h('div', { class: 'meter-fill', style: `width:${Math.round((n / qs.length) * 100)}%` }));

  function paintQuestion() {
    const q = qs[i];
    const next = h('button', { class: 'btn', disabled: answers[i] == null, onclick: advance }, i === qs.length - 1 ? 'Finish' : 'Next');
    const options = q.options.map((text, k) =>
      h('label', { class: 'opt' },
        h('input', { type: 'radio', name: 'answer', checked: answers[i] === k, onchange: () => { answers[i] = k; next.disabled = false; saveProgress(); } }),
        text));
    sheet.replaceChildren(
      h('h1', { class: 'sr-only' }, exam.title),
      h('p', { class: 'muted' }, `Question ${i + 1} of ${qs.length}`),
      h('p', { class: 'q' }, q.text),
      q.mathml ? fromHTML(q.mathml) : null,
      h('div', { role: 'radiogroup', 'aria-label': 'Answers' }, options));
    foot.replaceChildren(h('div', null, h('div', { class: 'bar-sub' }, `${i + 1} of ${qs.length}`), meter(i + 1)), next);
  }

  function advance() {
    if (i < qs.length - 1) {
      i += 1;
      saveProgress();
      paintQuestion();
      window.scrollTo(0, 0);
    } else {
      finish();
    }
  }

  async function finish() {
    const score = qs.reduce((n, q, k) => n + (answers[k] === q.answer ? 1 : 0), 0);
    try {
      await kvSet('practice:' + exam.id, { score, total: qs.length, at: new Date().toISOString() });
    } catch {
      /* the result is still shown */
    }
    queue('practice_result', { examId: exam.id, score, total: qs.length });
    del('kv', progressKey).catch(() => {});
    const heading = h('h1', null, `You scored ${score} of ${qs.length}`);
    sheet.replaceChildren(
      heading,
      h('p', { class: 'muted' }, 'Practice results stay on this device. Badge exams are graded on the server.'),
      h('div', { class: 'rows' }, qs.map((q, k) =>
        h('div', { class: 'row review' },
          h('div', { class: 'grow' },
            h('div', { class: 'name' }, q.text),
            h('div', { class: 'muted' }, answers[k] === q.answer ? 'Correct. ' + q.why : `Answer: ${q.options[q.answer]}. ${q.why}`))))));
    foot.replaceChildren(
      h('a', { class: 'btn ghost', href: '/exams' }, 'Done'),
      h('button', { class: 'btn', onclick: () => { i = 0; answers = []; saveProgress(); paintQuestion(); window.scrollTo(0, 0); } }, 'Try again'));
    heading.tabIndex = -1;
    heading.focus({ preventScroll: true });
    window.scrollTo(0, 0);
  }

  paintQuestion();
  return { el, title: exam.title, paper: 'white', chrome: false };
}
