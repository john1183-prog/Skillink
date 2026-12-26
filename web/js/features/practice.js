import { h } from '../core/dom.js';
import { api } from '../core/api.js';
import { store } from '../core/state.js';
import { skillById } from '../core/student.js';
import { loadCatalog, loadPack } from '../core/catalog.js';
import { addAnswer, addMinutes, clearSession, getLog, getSession, saveSession } from '../core/progress.js';
import { queue } from '../core/sync.js';
import { isCorrect, pickSession, prepare } from '../shared/practice.js';
import { loading, offlineBox, errorBox, stateBox } from '../ui/kit.js';
import { toast } from '../ui/toast.js';
import { count, firstAnswer } from '../core/count.js';

const SIZE = 5;
const TASTER = 3;
const LETTERS = 'ABCD';

// /practice/:skill and /try. Answers are graded on the device because practice never awards a badge. One question,
// an instant reason, resumes where you stopped, ends with a summary. Works offline from the cached pack.
export default function practice({ params, navigate }) {
  return run({ skillId: params.skill, navigate, taster: false });
}
export const taster = ({ navigate }) => run({ skillId: null, navigate, taster: true });

function run({ skillId, navigate, taster }) {
  let dead = false;
  const wrap = h('div', { class: 'q-wrap' }, loading());
  const show = (...kids) => { if (!dead) wrap.replaceChildren(...kids); };
  const back = (id) => (taster || !id ? '/' : '/skills/' + id);
  const top = (id, right) => h('div', { class: 'q-top' }, h('a', { class: 'crumbs', href: back(id) }, 'Close'), right);
  // A screen with no question on it still needs its one main heading, for people using a screen reader.
  const none = (id, box) => show(h('h1', { class: 'vh', tabindex: '-1' }, 'Practice'), top(id), box);
  go().catch(() => none(skillId, errorBox('We could not open this practice.')));
  return { el: wrap, title: 'Practice', chrome: false, paper: 'cream', destroy: () => { dead = true; }, focus: () => wrap.querySelector('h1') };

  async function pickSkill(catalog) {
    // The taster uses the first skill that has live questions, trying a few in career order.
    const ids = [...new Set(catalog.careers.flatMap((c) => c.required))].slice(0, 4);
    for (const id of ids) {
      const r = await loadPack(id);
      if (r.pack && r.pack.items.length) return { id, ...r };
    }
    return null;
  }

  async function go() {
    const { catalog } = await loadCatalog().then((c) => ({ catalog: c.catalog }));
    if (!catalog) return none(skillId, offlineBox('This practice is not on this phone yet.'));
    let id = skillId, res;
    if (taster) {
      res = await pickSkill(catalog);
      if (!res) return none(null, stateBox('empty', 'No sample questions yet', 'We are still checking the first questions. Pick a career and look around meanwhile.', h('a', { class: 'btn', href: '/careers' }, 'Pick a career')));
      id = res.id;
    } else {
      if (!skillById(catalog, id)) return none(null, stateBox('empty', 'We could not find that skill', 'It may have been renamed.', h('a', { class: 'btn', href: '/' }, 'Back to Home')));
      res = await loadPack(id);
    }
    if (!res.pack) return none(id, navigator.onLine === false ? offlineBox('This skill\'s questions are not on this phone yet.') : errorBox('The questions would not load.'));
    const skill = skillById(catalog, id);
    const items = res.pack.items;
    if (!items.length) return none(id, stateBox('empty', 'No practice questions are live yet', `A person checks every question before it appears. ${skill.name} has none live right now.`, h('a', { class: 'btn', href: '/skills/' + id }, 'Back to the skill')));
    let session = taster ? null : await getSession(id);
    // Questions that were reported or removed since the session began are dropped from it.
    if (session) {
      const keep = session.ids.map((q, k) => [q, k]).filter(([q]) => items.some((it) => it.id === q));
      if (keep.length !== session.ids.length || session.results.length >= session.ids.length) session = null;
    }
    if (!session) {
      const seed = (Date.now() & 0x7fffffff) >>> 0;
      const log = taster ? [] : await getLog(id);
      session = { seed, ids: pickSession(items, log, taster ? TASTER : SIZE, seed).map((it) => it.id), results: [], kinds: [] };
      if (!taster) await saveSession(id, session);
    }
    play(id, skill, items, session, res.stale);
  }

  function play(id, skill, items, session, stale) {
    const qs = session.ids.map((qid, k) => prepare(items.find((it) => it.id === qid), session.seed + k));
    const total = qs.length;
    const draw = () => (session.results.length >= total ? summary() : question(session.results.length));

    function question(i) {
      const q = qs[i];
      const shownAt = Date.now();
      const feedback = h('div', { 'aria-live': 'polite' });
      const nextBtn = h('button', { class: 'btn sun main-sun', onclick: () => draw() }, i === total - 1 ? 'See how you did' : 'Next');
      const submit = async (response) => {
        const ok = isCorrect(q, response);
        session.results.push(ok);
        session.kinds.push(q.kind);
        firstAnswer(performance.now());
        const at = Date.now();
        if (!taster) {
          await addAnswer(id, { id: q.id, ok, at, kind: q.kind });
          await addMinutes(at, at - shownAt);
          if (session.results.length < total) await saveSession(id, session);
        }
        const reportButton = !taster && store.get().user && store.get().user.role === 'candidate'
          ? h('button', { class: 'btn ghost report-q', type: 'button', onclick: async () => {
            reportButton.disabled = true;
            const r = await api('/api/v1/reports', { method: 'POST', body: { kind: 'question', targetId: q.id } });
            if (r.ok) reportButton.replaceWith(h('p', { class: 'muted' }, 'Thanks. A person will read your report.'));
            else {
              reportButton.disabled = false;
              toast(r.status === 0 ? "You're offline. Try again when you're connected." : (r.data?.error?.message || 'Could not send your report. Try again.'));
            }
          } }, 'Report this question')
          : null;
        feedback.replaceChildren(h('div', { class: 'verdict ' + (ok ? 'ok' : 'no') },
          h('b', null, ok ? 'Correct' : 'Not quite'), h('p', null, q.why || 'No explanation has been written for this one.'),
          !ok && q.kind === 'order' ? h('ol', null, q.order.map((k) => h('li', null, q.lines[k]))) : null,
          q.sources[0] ? h('p', { class: 'src' }, 'Source: ' + q.sources[0]) : null), ...[nextBtn, reportButton].filter(Boolean));
        nextBtn.focus({ preventScroll: false });
      };
      const body = q.kind === 'order' ? orderBody(q, submit) : choiceBody(q, submit);
      const stem = h('h1', { class: 'q', tabindex: '-1' }, q.stem);
      show(top(id, h('span', { class: 'muted' }, `${i + 1} of ${total}`)),
        h('div', { class: 'meter wide', role: 'progressbar', 'aria-valuemin': '0', 'aria-valuemax': String(total), 'aria-valuenow': String(i), 'aria-label': 'Progress' },
          h('div', { class: 'meter-fill', style: `width:${(i / total) * 100}%` })),
        h('div', { class: 'q-card' },
          h('p', { class: 'muted' }, taster ? 'One free question' : skill.name + ' · practice, works offline' + (stale ? ' · saved copy' : '')),
          stem, q.code ? h('pre', { class: 'pre' }, q.code) : null, body, feedback));
      stem.focus({ preventScroll: true });
    }

    function summary() {
      const right = session.results.filter(Boolean).length;
      count(navigator.onLine === false ? 'practice_done_offline' : 'practice_done');
      if (!taster) { clearSession(id); queue('practice_result', { examId: id, score: right, total }); }
      const again = async () => { session = null; await clearSession(id); go(); };
      show(top(id), h('div', { class: 'q-card' },
        h('h1', { class: 'q', tabindex: '-1' }, `You got ${right} of ${total}`),
        h('p', null, taster ? 'That is how practice works: a question, then the reason. Pick a career to see what to learn first.' : 'Practice stays on this phone and never changes a badge. The exam is where you prove it.'),
        taster
          ? h('a', { class: 'btn sun main-sun', href: '/careers' }, 'Pick a career')
          : h('div', null, h('button', { class: 'btn sun main-sun', onclick: again }, 'Practise more'), h('div', { class: 'actions' }, h('a', { class: 'btn ghost', href: '/skills/' + id }, 'Back to the skill'), h('a', { class: 'btn ghost', href: '/' }, 'Home')))));
      wrap.querySelector('h1')?.focus({ preventScroll: true });
    }
    draw();
  }
}

export function choiceBody(q, submit) {
  const box = h('div', { role: 'group', 'aria-label': 'Answers' });
  const buttons = q.options.map((text, k) => h('button', { class: 'choice', onclick: () => {
    // Colour is never the only signal: the right answer and a wrong pick also say so in words.
    buttons.forEach((b, j) => { b.disabled = true; if (j === q.correct) { b.classList.add('right'); b.append(h('span', { class: 'flag' }, 'Right answer')); } else if (j === k) { b.classList.add('wrong'); b.append(h('span', { class: 'flag' }, 'Your pick')); } });
    submit(k);
  } }, h('span', { class: 'mk' }, LETTERS[k]), text));
  box.append(...buttons);
  return box;
}

// Order questions: tap the lines in the order they belong; tap a placed line to take it back; then Check.
function orderBody(q, submit) {
  const placed = [];
  const list = h('ol', { 'aria-label': 'Your order' });
  const pool = h('div');
  const check = h('button', { class: 'btn', disabled: true, onclick: () => { check.disabled = true; pool.querySelectorAll('button').forEach((b) => { b.disabled = true; }); list.querySelectorAll('button').forEach((b) => { b.disabled = true; }); submit([...placed]); } }, 'Check');
  const paint = () => {
    list.replaceChildren(...placed.map((k) => h('li', null, h('button', { class: 'link', onclick: () => { placed.splice(placed.indexOf(k), 1); paint(); } }, q.lines[k]))));
    pool.replaceChildren(...q.lines.map((l, k) => (placed.includes(k) ? null : h('button', { class: 'choice', onclick: () => { placed.push(k); paint(); } }, l))));
    check.disabled = placed.length !== q.lines.length;
  };
  paint();
  return h('div', null, h('p', { class: 'muted' }, 'Tap the steps in order. Tap a placed step to take it back.'), pool, h('div', { class: 'placed' }, list), h('div', { class: 'actions' }, check));
}
