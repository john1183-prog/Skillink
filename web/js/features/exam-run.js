// The exam runner and the review screen. The phone saves every answer first and uploads when it can; the server clock and
// the server's marking decide everything, so nothing here grades, and nothing here blocks copying, switching apps or anything else.
import { h } from '../core/dom.js';
import { api } from '../core/api.js';
import { loading, stateBox } from '../ui/kit.js';
import { clearOpenExam, dropRun, loadRun, newRun, saveRun, setOpenExam, upload } from '../core/exam-store.js';
import { TERMS, answered, clock, counts, markCrossed, mergeServer, offsetFrom, orderResponse, pendingOf, phaseAt, retryDelay, setAnswer, spoken } from '../shared/exam.js';

const RUNNING = ['issued', 'in_progress'];

export default function runner({ params, navigate }) {
  const id = params.id;
  const el = h('div', { class: 'exam' }, loading());
  const say = h('div', { class: 'vh', role: 'status', 'aria-live': 'polite' });
  let run = null, mode = 'q', dead = false, fails = 0, uploading = false, submitting = false, finished = false, retry = null, ticker = null, qStart = 0, lastLeft = Infinity, lastCat = '', n = 0, hiddenAt = 0, reportOpen = false;
  let bar, timerEl, saveEl, banner, body;

  const now = () => Date.now() + run.offset;
  const left = () => run.deadlineAt - now();
  const announce = (t) => { say.textContent = ''; setTimeout(() => { say.textContent = t; }, 60); };
  const persist = () => saveRun(run);
  const offline = () => !navigator.onLine || fails > 0;

  function paintSave() { const w = pendingOf(run).length; saveEl.textContent = w ? 'Saved on this phone' : 'Saved'; saveEl.dataset.state = w ? 'pending' : 'ok'; }
  function paintBanner() {
    const phase = phaseAt(now(), run.deadlineAt, run.graceMs);
    let cat = '', msg = '';
    if (signedOut) { cat = 'auth'; msg = 'You were signed out. Your answers are saved on this phone. Sign in to send them. '; }
    else if (phase === 'over') { cat = 'over'; msg = 'Time and the upload window are over. Answers that only reached this phone can no longer be counted. Reconnect to see your result.'; }
    else if (phase === 'grace') { cat = offline() ? 'grace-off' : 'grace'; msg = offline() ? `Time is up. Reconnect within ${clock(run.deadlineAt + run.graceMs - now())} to upload your answers. They are safe on this phone.` : 'Time is up. Sending your answers.'; }
    else if (offline()) { cat = 'off'; msg = `You are offline. Your answers are saved on this phone and upload when you are back. You still have ${clock(left())}.`; }
    // The sign-in link is built once, so a repaint never takes focus away from it.
    if (!(cat === 'auth' && banner.dataset.kind === 'auth')) {
      banner.hidden = !msg; banner.textContent = msg; banner.dataset.kind = cat;
      if (cat === 'auth') banner.append(h('a', { class: 'inline', href: '/signin?next=/exam/run/' + id }, 'Sign in'));
    }
    if (cat !== lastCat) { lastCat = cat; announce(cat === '' ? 'You are back online. Your answers are uploading.' : msg); }
  }
  async function toResult() { finished = true; await clearOpenExam(); await dropRun(id); navigate('/exam/result/' + id, { replace: true }); }
  const kick = (ms) => { clearTimeout(retry); retry = setTimeout(sync, ms); };
  let signedOut = false;
  async function sync() {
    if (uploading || dead || finished) return;
    uploading = true;
    try {
      const r = await upload(run);
      if (r.closed) return toResult();
      fails = r.ok ? 0 : fails + 1;
      signedOut = r.status === 401;
      await persist(); paintSave(); paintBanner();
      if (!r.ok) kick(retryDelay(fails));
    } finally { uploading = false; }
    if (!dead && !finished && fails === 0 && pendingOf(run).length) kick(300);
  }
  async function submit(auto) {
    if (submitting || finished) return;
    submitting = true; const btn = body.querySelector('[data-submit]'); if (btn) btn.disabled = true;
    const note = (t) => { const m = body.querySelector('[data-submit-note]'); if (m) m.textContent = t; };
    leave();
    const up = await upload(run); await persist();
    if (up.closed) return toResult();
    if (!up.ok) { fails++; submitting = false; if (btn) btn.disabled = false; signedOut = up.status === 401; note(auto || signedOut ? '' : `Your answers could not be sent yet. They are saved on this phone. ${up.status ? 'Try again in a moment.' : 'Submit again when you are online.'}`); paintBanner(); paintSave(); return; }
    const r = await api(`/api/v1/attempts/${id}/submit`, { method: 'POST' });
    if (r.ok) return toResult();
    submitting = false; if (btn) btn.disabled = false;
    if (r.status === 401) { signedOut = true; paintBanner(); } else if (r.status === 0) { fails++; paintBanner(); note('You are offline. Submit again when you are back online.'); } else note('That did not send. Try again.');
  }
  function tick() {
    const l = left(), phase = phaseAt(now(), run.deadlineAt, run.graceMs);
    timerEl.textContent = clock(l); n++;
    const m = markCrossed(lastLeft, l); lastLeft = l; if (m) announce(spoken(m));
    paintBanner();
    if (phase !== 'running' && !submitting && !finished && (n % 5 === 1 || (navigator.onLine && fails === 0))) submit(true);
  }
  const leave = () => { const p = run.paper[run.cur]; if (p && qStart) { run.spent[p.itemId] = (run.spent[p.itemId] ?? 0) + (Date.now() - qStart); qStart = 0; } };

  function answer(p, response) {
    const t = Date.now(); const spent = (run.spent[p.itemId] ?? 0) + (qStart ? t - qStart : 0);
    setAnswer(run, p.itemId, response, spent, t);
    saveEl.textContent = 'Saving'; saveEl.dataset.state = 'pending';
    persist().then(() => { if (!dead) paintSave(); });
    kick(400);
  }

  function choiceBody(p) {
    const cur = run.answers[p.itemId]?.response?.choice;
    const btns = p.body.options.map((text, k) => h('button', { type: 'button', class: 'choice' + (cur === k ? ' on' : ''), 'aria-pressed': String(cur === k), onclick: () => { answer(p, { choice: k }); btns.forEach((b, j) => { b.classList.toggle('on', j === k); b.setAttribute('aria-pressed', String(j === k)); }); } }, h('span', { class: 'mk', 'aria-hidden': 'true' }, 'ABCDEFGH'[k]), text));
    return h('div', { class: 'choices', role: 'group', 'aria-label': 'Answers' }, btns);
  }
  function orderBody(p) {
    const lines = p.body.lines, saved = run.answers[p.itemId]?.response?.order;
    const placed = saved ? [...saved] : [];
    const pool = h('div', { class: 'choices' }), list = h('ol', { 'aria-label': 'Your order' });
    const paint = () => {
      pool.replaceChildren(...lines.map((l, k) => (placed.includes(k) ? null : h('button', { type: 'button', class: 'choice', onclick: () => { placed.push(k); paint(); const r = orderResponse(placed, lines.length); if (r) answer(p, r); } }, l))).filter(Boolean));
      list.replaceChildren(...placed.map((k) => h('li', null, h('button', { type: 'button', class: 'choice on', 'aria-label': `${lines[k]}, placed. Tap to take it back`, onclick: () => { placed.splice(placed.indexOf(k), 1); paint(); } }, lines[k]))));
    };
    paint();
    return h('div', null, h('p', { class: 'muted' }, 'Tap the steps in the order they belong. Tap a placed step to take it back. Your answer saves once every step is placed.'), pool, h('div', { class: 'placed' }, list));
  }

  function reportForm(p) {
    const ta = h('textarea', { id: 'rn', maxlength: TERMS.reportNote }), msg = h('p', { class: 'note', role: 'status' });
    const send = h('button', { type: 'button', class: 'btn sun', onclick: () => {
      run.reports.push({ itemId: p.itemId, note: ta.value.trim(), done: null }); persist(); kick(0);
      msg.textContent = 'Thank you. A person will read it. It is sent along with your answers.'; send.disabled = true; ta.disabled = true;
    } }, 'Send report');
    return h('div', { class: 'field x-report' }, h('label', { for: 'rn' }, 'What is wrong with this question? (optional)'), ta, h('div', { class: 'actions' }, send, h('button', { type: 'button', class: 'btn ghost', onclick: () => { reportOpen = false; show(); } }, 'Cancel')), msg);
  }

  let shown = null; // focus moves only when a different question or the review opens, never on a repaint
  function showQuestion(i) {
    leave(); run.cur = i; qStart = Date.now(); persist();
    const p = run.paper[i], total = run.paper.length, marked = run.marked.includes(p.itemId);
    const markBtn = h('button', { type: 'button', class: 'btn ghost small', 'aria-pressed': String(marked), onclick: () => {
      const on = !run.marked.includes(p.itemId); run.marked = on ? [...run.marked, p.itemId] : run.marked.filter((x) => x !== p.itemId);
      markBtn.setAttribute('aria-pressed', String(on)); markBtn.textContent = on ? 'Marked' : 'Mark for review'; persist();
    } }, marked ? 'Marked' : 'Mark for review');
    const go = (j) => { mode = 'q'; reportOpen = false; showQuestion(j); };
    body.replaceChildren(h('div', { class: 'q-card' },
      h('p', { class: 'x-count' }, `Question ${i + 1} of ${total}`),
      h('h1', { class: 'q', tabindex: '-1', id: 'stem' }, p.body.stem),
      p.kind === 'order' ? orderBody(p) : choiceBody(p),
      h('div', { class: 'actions x-tools' }, markBtn, h('button', { type: 'button', class: 'btn ghost small', onclick: () => { reportOpen = !reportOpen; show(); } }, 'Report this question')),
      reportOpen ? reportForm(p) : null),
    h('div', { class: 'actions x-nav' },
      i > 0 ? h('button', { type: 'button', class: 'btn ghost', onclick: () => go(i - 1) }, 'Previous') : null,
      i < total - 1 ? h('button', { type: 'button', class: 'btn main', onclick: () => go(i + 1) }, 'Next') : h('button', { type: 'button', class: 'btn main', onclick: () => { leave(); mode = 'review'; show(); } }, 'Review'),
      h('button', { type: 'button', class: 'btn ghost x-review', onclick: () => { leave(); mode = 'review'; show(); } }, 'Review and submit')));
    if (shown !== i) body.querySelector('#stem').focus({ preventScroll: true });
    shown = i;
  }

  function showReview() {
    leave(); const c = counts(run), open = c.total - c.answered;
    const rows = run.paper.map((p, i) => h('button', { type: 'button', class: 'big-row x-row', onclick: () => { mode = 'q'; showQuestion(i); } },
      h('div', { class: 'grow' }, h('b', null, `Question ${i + 1}`)),
      h('span', { class: 'x-tag ' + (answered(run, p.itemId) ? 'done' : 'open') }, answered(run, p.itemId) ? 'Answered' : 'No answer'),
      run.marked.includes(p.itemId) ? h('span', { class: 'x-tag mark' }, 'Marked') : null));
    body.replaceChildren(h('div', { class: 'q-card' },
      h('h1', { class: 'sub', tabindex: '-1' }, 'Review'),
      h('p', { class: 'fact' }, h('b', null, `${c.answered} of ${c.total} answered`), c.marked ? `, ${c.marked} marked.` : '.', open ? ` ${open} without an answer will count as wrong.` : ''),
      h('div', { class: 'rows' }, rows),
      h('p', { class: 'note', role: 'alert', 'data-submit-note': '' }),
      h('div', { class: 'actions' }, h('button', { type: 'button', class: 'btn ghost', onclick: () => { mode = 'q'; showQuestion(Math.min(run.cur, run.paper.length - 1)); } }, 'Back to questions'), h('button', { type: 'button', class: 'btn sun main-sun', 'data-submit': '', onclick: () => submit(false) }, 'Submit exam'))));
    body.querySelector('h1').focus({ preventScroll: true });
    shown = null;
  }
  function show() { if (mode === 'review') showReview(); else showQuestion(run.cur); }

  function onVis() {
    if (document.hidden) { hiddenAt = Date.now(); return; }
    if (hiddenAt) { run.hidden.n++; run.hidden.ms += Date.now() - hiddenAt; hiddenAt = 0; persist(); kick(0); }
  }
  const onNet = () => { fails = 0; paintBanner(); kick(0); };
  const onOff = () => paintBanner();

  function begin() {
    timerEl = h('span', { class: 'x-timer', role: 'timer', 'aria-live': 'off', 'aria-label': 'Time left' }, clock(left()));
    saveEl = h('span', { class: 'x-save', 'aria-live': 'off' }); banner = h('p', { class: 'x-banner', hidden: true });
    bar = h('div', { class: 'x-bar' }, h('span', { class: 'x-brand' }, 'Exam'), saveEl, timerEl);
    body = h('div', { class: 'x-body' });
    el.replaceChildren(bar, banner, body, say);
    paintSave(); show(); tick();
    ticker = setInterval(tick, 1000);
    document.addEventListener('visibilitychange', onVis); addEventListener('online', onNet); addEventListener('offline', onOff);
    if (pendingOf(run).length || run.reports.some((r) => !r.done)) kick(0);
  }

  (async () => {
    const local = await loadRun(id);
    const res = await api(`/api/v1/attempts/${id}`);
    if (dead) return;
    if (res.ok) {
      const at = res.data.attempt;
      if (!RUNNING.includes(at.state)) return toResult();
      run = local ?? newRun(at, Date.now());
      run.offset = offsetFrom(at.serverNow, Date.now()); run.deadlineAt = at.deadlineAt; run.graceMs = at.graceMs;
      mergeServer(run, at.answers);
    } else if (res.status === 404) return el.replaceChildren(stateBox('error', 'We could not find that exam', 'It may belong to another account.', h('a', { class: 'btn ghost', href: '/' }, 'Home')));
    else if (local) run = local;
    else if (res.status === 401) return el.replaceChildren(stateBox('empty', 'Sign in to carry on', 'You were signed out. The exam clock is still running.', h('a', { class: 'btn', href: '/signin?next=/exam/run/' + id }, 'Sign in')));
    else if (res.status) return el.replaceChildren(stateBox('error', 'That did not load', 'Try again in a moment.', h('button', { class: 'btn ghost', onclick: () => location.reload() }, 'Try again')));
    else return el.replaceChildren(stateBox('offline', 'You are offline', 'This exam is open on our side but not saved on this phone yet. Reconnect to carry on.', h('button', { class: 'btn ghost', onclick: () => navigate('/exam/run/' + id, { replace: true }) }, 'Try again')));
    await persist(); await setOpenExam(id, run.skillId, run.deadlineAt + run.graceMs - run.offset);
    if (!dead) begin();
  })();

  return { el, title: 'Exam', paper: 'white', chrome: false, destroy: () => { dead = true; clearInterval(ticker); clearTimeout(retry); document.removeEventListener('visibilitychange', onVis); removeEventListener('online', onNet); removeEventListener('offline', onOff); } };
}
