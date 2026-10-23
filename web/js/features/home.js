import { h } from '../core/dom.js';
import { store } from '../core/state.js';
import { promptInstall } from '../core/pwa.js';
import { band } from '../ui/band.js';
import { ring } from '../ui/ring.js';

export default async function home() {
  const status = h('span', { class: 'chip' }, 'Offline');
  const signin = h('a', { class: 'chip', href: '/signin' }, 'Sign in');
  const paintStatus = (s) => {
    status.hidden = s.online; // only say something when it matters
    signin.hidden = Boolean(s.user);
  };
  paintStatus(store.get());

  const install = h('button', { class: 'btn ghost', onclick: () => promptInstall() }, 'Install app');
  const paintInstall = (s) => {
    install.hidden = !s.canInstall;
  };
  paintInstall(store.get());

  const offs = [store.subscribe(paintStatus), store.subscribe(paintInstall)];

  const el = h('div', null,
    band({ actions: [status, signin, h('a', { class: 'chip', href: '/settings' }, 'Settings')] },
      h('div', { class: 'score' },
        ring(null),
        h('div', null,
          h('h1', { class: 'band-title' }, 'Career readiness'),
          h('p', null, 'Not measured yet. Pick a career to see your gaps.')))),
    h('section', { class: 'sheet' },
      h('h2', null, 'Start here'),
      h('p', { class: 'muted' }, 'This is the app skeleton, so what you see here is sample content.'),
      h('div', { class: 'rows' },
        row('/learn', 'See the sample roadmap', 'Offline'),
        row('/exams/practice/rl-circuit', 'Try an offline practice quiz', 'Offline'),
        row('/passport', 'Check your passport', 'Empty')),
      h('div', { class: 'actions' }, install)));

  return { el, title: 'Home', destroy: () => offs.forEach((off) => off()) };
}

function row(href, name, tag) {
  return h('a', { class: 'row', href },
    h('div', { class: 'grow' }, h('div', { class: 'name' }, name)),
    h('span', { class: 'tag mute' }, tag));
}
