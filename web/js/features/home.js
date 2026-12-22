import { h } from '../core/dom.js';
import { store } from '../core/state.js';
import { promptInstall } from '../core/pwa.js';
import { band } from '../ui/band.js';
import { ring } from '../ui/ring.js';
import { loadStudent } from '../core/student.js';
import { stateTag, offlineBox } from '../ui/kit.js';

// Home: the roadmap when there is a career, otherwise "Home, new visitor" (entry.js decides who sees the landing page).
export default async function home() {
  const s = await loadStudent();
  return s.career && s.rm ? roadmapHome(s) : newVisitor(s);
}

const chips = (extra = []) => {
  const online = h('span', { class: 'chip' }, 'Offline');
  const signin = h('a', { class: 'chip', href: '/signin' }, 'Sign in');
  const paint = (st) => { online.hidden = st.online; signin.hidden = Boolean(st.user); };
  paint(store.get());
  return { nodes: [online, signin, ...extra], off: store.subscribe(paint) };
};

// ---- Home, new visitor ----
function newVisitor(s) {
  const c = chips([h('a', { class: 'chip', href: '/jobs' }, 'Opportunities'), h('a', { class: 'chip', href: '/settings' }, 'Settings')]);
  const install = h('button', { class: 'btn ghost', onclick: () => promptInstall() }, 'Install app');
  const off = store.subscribe((st) => { install.hidden = !st.canInstall; });
  install.hidden = !store.get().canInstall;
  const body = s.catalog === null
    ? offlineBox('Careers are not on this phone yet.')
    : h('div', null,
      h('a', { class: 'btn sun main-sun', href: '/careers' }, 'Pick a career'),
      h('div', { class: 'actions' }, h('a', { class: 'btn ghost', href: '/try' }, 'Try one question'), install));
  const el = h('div', null,
    band({ actions: c.nodes },
      h('div', { class: 'score' }, ring(null), h('div', null, h('h1', { class: 'band-title' }, 'Welcome to Skillink'), h('p', null, 'Pick a career to see what to learn first.')))),
    h('section', { class: 'sheet' }, h('h2', null, 'Start here'), h('p', { class: 'muted' }, 'No account needed. Practice stays on this phone.'), body));
  return { el, title: 'Home', destroy: () => { c.off(); off(); } };
}

// ---- Home with a career: the roadmap ----
function roadmapHome({ rm, step: next, catalog }) {
  const c = chips([h('a', { class: 'chip', href: '/jobs' }, 'Opportunities'), h('a', { class: 'chip', href: '/settings' }, 'Settings')]);
  const { count, total } = rm.coverage;
  const label = { exam: 'Continue your exam', practice: 'Continue practising', renew: 'Renew a badge', next: 'Start next skill' };
  const nextName = next ? catalog.skills.find((k) => k.id === next.skillId)?.name : null;
  // "Start" only for a skill with no practice yet; one already under way says so.
  if (next && next.kind === 'next' && rm.states[next.skillId] !== 'not_started') label.next = rm.states[next.skillId] === 'ready' ? 'Practise or take the exam' : 'Keep practising';
  const main = next
    ? h('a', { class: 'btn sun main-sun', href: next.kind === 'exam' && next.attemptId ? '/exam/run/' + next.attemptId : next.kind === 'exam' || next.kind === 'renew' ? '/skills/' + next.skillId : '/practice/' + next.skillId }, label[next.kind] + (nextName ? ': ' + nextName : ''))
    : h('p', { class: 'good-line' }, 'Every required skill is verified.');
  const row = (k) => h('a', { class: 'big-row', href: '/skills/' + k.id },
    h('div', { class: 'grow' }, h('b', null, k.name), h('span', { class: 'sub-line' }, k.summary)), stateTag(k.state));
  const el = h('div', null,
    band({ actions: c.nodes },
      h('div', { class: 'score' },
        h('a', { class: 'ring-link', href: '/insights', 'aria-label': 'Your progress' }, ring(rm.coverage.percent)),
        h('div', null, h('h1', { class: 'band-title' }, `${count} of ${total} verified`), h('p', null, rm.career.name + ' · weighted by how much each skill matters')))),
    h('section', { class: 'sheet' },
      main,
      h('h2', { class: 'sub' }, 'Your roadmap'),
      h('div', { class: 'rows' }, rm.skills.map(row)),
      rm.preferred.length ? h('h2', { class: 'sub' }, 'Nice to have') : null,
      rm.preferred.length ? h('div', { class: 'rows' }, rm.preferred.map(row)) : null,
      h('div', { class: 'actions' }, h('a', { class: 'btn ghost', href: '/careers' }, 'Change career'), h('a', { class: 'btn ghost', href: '/insights' }, 'Your progress'))));
  return { el, title: 'Home', destroy: c.off };
}
