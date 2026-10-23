import { h } from '../core/dom.js';
import { store } from '../core/state.js';
import { band } from '../ui/band.js';

export default async function passport() {
  const el = h('div', null,
    band({ slim: true }),
    h('section', { class: 'sheet' },
      h('h1', null, 'Passport'),
      h('p', { class: 'muted' }, 'No verified skills yet.'),
      h('p', { style: 'margin-top:16px' }, 'Verified skills appear here after you pass a badge exam online. Each one shows how it was verified, when, and on which question-bank version, signed so an employer can check it.'),
      h('div', { class: 'actions' },
        h('a', { class: 'btn', href: '/exams' }, 'Go to exams'),
        store.get().user ? null : h('a', { class: 'btn ghost', href: '/signin?next=/passport' }, 'Sign in to keep your progress'))));
  return { el, title: 'Passport' };
}
