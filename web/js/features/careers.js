import { h } from '../core/dom.js';
import { band } from '../ui/band.js';
import { loadStudent } from '../core/student.js';
import { setCareer, getCompass, setCompass } from '../core/progress.js';
import { scoreCompass, rerank } from '../shared/compass.js';
import { stateBox, offlineBox } from '../ui/kit.js';

const shell = (...kids) => h('div', null, band({ slim: true }), h('section', { class: 'sheet' }, ...kids));

// ---- Career picker: large rows, one line each. The optional Compass re-ranks the same list. ----
export async function picker() {
  const { catalog, career } = await loadStudent();
  if (!catalog) return { el: shell(h('h1', null, 'Pick a career'), offlineBox('Careers are not on this phone yet.')), title: 'Careers' };
  const answers = await getCompass();
  const result = answers ? scoreCompass(catalog.compass, answers) : null;
  const ids = result ? rerank(catalog.careers.map((c) => c.id), result) : catalog.careers.map((c) => c.id);
  const ranked = Boolean(result && result.answered > 0 && result.ranked.some((r) => r.points > 0));
  const rows = ids.map((id, i) => {
    const c = catalog.careers.find((x) => x.id === id);
    return h('a', { class: 'big-row', href: '/careers/' + c.id },
      h('div', { class: 'grow' }, h('b', null, c.name), h('span', { class: 'sub-line' }, c.summary)),
      ranked && i === 0 ? h('span', { class: 'tag best' }, 'Best match') : career?.id === c.id ? h('span', { class: 'tag good' }, 'Yours') : null);
  });
  const el = shell(
    h('h1', null, 'Pick a career'),
    h('p', { class: 'muted' }, ranked ? 'Ordered by your answers. You can still pick any of them.' : 'You can change this any time.'),
    h('div', { class: 'rows' }, rows),
    h('div', { class: 'actions' }, h('a', { class: 'btn ghost', href: '/careers/quiz' }, ranked ? 'Answer the questions again' : 'Not sure? Answer 10 questions')));
  return { el, title: 'Careers' };
}

// ---- Compass: one question per screen, offline, ends back on the picker ----
export async function quiz({ navigate }) {
  const { catalog } = await loadStudent();
  if (!catalog) return { el: shell(h('h1', null, 'Ten questions'), offlineBox('The questions are not on this phone yet.')), title: 'Compass' };
  const qs = catalog.compass.questions;
  const answers = Array(qs.length).fill(null);
  let i = 0;
  const wrap = h('div', { class: 'q-wrap' });
  const finish = async () => { await setCompass(answers); navigate('/careers'); };
  const pick = (k) => { answers[i] = k; next(); };
  const next = () => { if (i === qs.length - 1) finish(); else { i += 1; paint(); } };
  function paint() {
    const q = qs[i];
    const title = h('h1', { class: 'q', tabindex: '-1' }, q.text);
    wrap.replaceChildren(
      h('div', { class: 'q-top' }, h('a', { class: 'crumbs', href: '/careers' }, 'Close'), h('span', { class: 'muted' }, `${i + 1} of ${qs.length}`)),
      h('div', { class: 'meter wide', role: 'progressbar', 'aria-valuemin': '0', 'aria-valuemax': String(qs.length), 'aria-valuenow': String(i + 1), 'aria-label': 'Progress' },
        h('div', { class: 'meter-fill', style: `width:${((i + 1) / qs.length) * 100}%` })),
      h('div', { class: 'q-card' }, title, q.options.map((o, k) => h('button', { class: 'choice', onclick: () => pick(k) }, o.text)),
        h('div', { class: 'actions' }, i > 0 ? h('button', { class: 'link', onclick: () => { i -= 1; paint(); } }, 'Back') : null, h('button', { class: 'link', onclick: next }, 'Skip'))));
    title.focus({ preventScroll: true });
  }
  paint();
  return { el: wrap, title: 'Compass', chrome: false, focus: () => wrap.querySelector('h1') };
}

// ---- Career detail: the work in three lines, the skills it needs, Choose this career ----
export async function detail({ params, navigate }) {
  const { catalog, career } = await loadStudent();
  if (!catalog) return { el: shell(h('h1', null, 'Career'), offlineBox('This career is not on this phone yet.')), title: 'Career' };
  const c = catalog.careers.find((x) => x.id === params.id);
  if (!c) return { el: shell(h('h1', null, 'Career not found'), stateBox('empty', 'We could not find that career', 'It may have been renamed.', h('a', { class: 'btn', href: '/careers' }, 'See all careers'))), title: 'Not found' };
  const name = (id) => catalog.skills.find((s) => s.id === id)?.name ?? id;
  const choose = async () => { await setCareer(c.id); navigate('/'); };
  const el = shell(
    h('a', { class: 'crumbs', href: '/careers' }, 'All careers'),
    h('h1', null, c.name),
    h('p', null, c.summary),
    c.work?.length ? h('ol', { class: 'work' }, c.work.map((l) => h('li', null, l))) : null,
    h('h2', { class: 'sub' }, 'Skills you need'),
    h('div', { class: 'pill-row' }, c.required.map((id) => h('a', { class: 'chip dark', href: '/skills/' + id }, name(id)))),
    c.preferred.length ? h('p', { class: 'muted' }, 'Nice to have: ' + c.preferred.map(name).join(', ')) : null,
    career?.id === c.id
      ? h('a', { class: 'btn sun main-sun', href: '/' }, 'This is your career: open your roadmap')
      : h('button', { class: 'btn sun main-sun', onclick: choose }, 'Choose this career'),
    h('p', null, h('a', { class: 'crumbs', href: '/insights/market' }, 'Market at a glance')));
  return { el, title: c.name };
}
