import { h, fromHTML } from '../core/dom.js';
import { band } from '../ui/band.js';
import { roadmapSample } from '../data/sample.js';

const icon = (inner) => fromHTML(`<svg width="24" height="24" viewBox="0 0 24 24" aria-hidden="true">${inner}</svg>`);
const ICONS = {
  verified: () => icon('<circle cx="12" cy="12" r="11" fill="#2f6b4f"/><path d="M7 12.5l3.2 3L17 9" fill="none" stroke="#f6f1e4" stroke-width="2"/>'),
  practice: () => icon('<circle cx="12" cy="12" r="10" fill="none" stroke="#1e3a5f" stroke-width="2"/>'),
  todo: () => icon('<circle cx="12" cy="12" r="10" fill="none" stroke="#9aa1ae" stroke-width="2"/>'),
};
const LABEL = { verified: ['Verified', 'good'], practice: ['Practice open', 'info'], todo: ['To verify', 'mute'] };

export default async function learn() {
  const rows = roadmapSample.map((s) =>
    h('div', { class: 'row' },
      ICONS[s.state](),
      h('div', { class: 'grow' }, h('div', { class: 'name' }, s.name), h('div', { class: 'muted' }, s.method)),
      h('span', { class: 'tag ' + LABEL[s.state][1] }, LABEL[s.state][0])));

  const el = h('div', null,
    band({ slim: true }),
    h('section', { class: 'sheet' },
      h('h1', null, 'Your roadmap'),
      h('p', { class: 'muted' }, 'Sample roadmap. Real roadmaps arrive with the content packs.'),
      h('div', { class: 'rows' }, rows)));
  return { el, title: 'Learn' };
}
