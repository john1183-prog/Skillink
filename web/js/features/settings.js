import { h } from '../core/dom.js';
import { store } from '../core/state.js';
import { setEffects } from '../core/effects.js';
import { promptInstall } from '../core/pwa.js';
import { band } from '../ui/band.js';

const MODES = [
  ['auto', 'Auto', 'Turns glass blur off on low-memory phones and in data saver.'],
  ['full', 'Full', 'Always use glass blur.'],
  ['reduced', 'Reduced', 'Flat panels. Faster on cheap phones.'],
];

export default async function settings() {
  const build = h('span', null, '…');
  fetch('/version.json').then((r) => r.json()).then((v) => { build.textContent = v.build; }).catch(() => { build.textContent = 'dev'; });

  const persisted = h('span', null, '…');
  if (navigator.storage && navigator.storage.persisted) {
    navigator.storage.persisted().then((p) => { persisted.textContent = p ? 'Yes' : 'Not yet'; }).catch(() => { persisted.textContent = 'Unknown'; });
  } else {
    persisted.textContent = 'Unknown';
  }

  const current = store.get().effects;
  const modes = MODES.map(([value, label, hint]) =>
    h('label', { class: 'opt' },
      h('input', { type: 'radio', name: 'effects', checked: current === value, onchange: () => setEffects(value) }),
      h('span', null, h('strong', null, label), h('span', { class: 'muted' }, ' · ' + hint))));

  const install = h('button', { class: 'btn ghost', onclick: () => promptInstall() }, 'Install app');
  const paintInstall = (s) => { install.hidden = !s.canInstall; };
  paintInstall(store.get());
  const off = store.subscribe(paintInstall);

  const el = h('div', null,
    band({ slim: true }),
    h('section', { class: 'sheet' },
      h('h1', null, 'Settings'),
      h('h2', { style: 'font-size:18px;margin-top:20px' }, 'Glass effects'),
      h('div', { role: 'radiogroup', 'aria-label': 'Glass effects', style: 'margin-top:10px' }, modes),
      h('div', { class: 'actions' }, install),
      h('div', { class: 'rows' },
        h('div', { class: 'row' }, h('div', { class: 'grow' }, 'Build'), h('span', { class: 'tag mute' }, build)),
        h('div', { class: 'row' }, h('div', { class: 'grow' }, 'Offline storage protected'), h('span', { class: 'tag mute' }, persisted)))));
  return { el, title: 'Settings', destroy: off };
}
