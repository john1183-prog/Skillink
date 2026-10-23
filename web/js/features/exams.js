import { h } from '../core/dom.js';
import { kvGet } from '../core/db.js';
import { store } from '../core/state.js';
import { band } from '../ui/band.js';
import { practiceSample } from '../data/sample.js';

export default async function exams() {
  let last = null;
  try {
    last = await kvGet('practice:' + practiceSample.id);
  } catch {
    /* no saved result */
  }
  const sub = last ? `Practice · last score ${last.score} of ${last.total}` : 'Practice · works offline';

  const el = h('div', null,
    band({ slim: true }),
    h('section', { class: 'sheet' },
      h('h1', null, 'Exams'),
      h('p', { class: 'muted' }, 'Practice works offline and needs no account. Badge exams need internet and an account.'),
      h('div', { class: 'rows' },
        h('a', { class: 'row', href: '/exams/practice/' + practiceSample.id },
          h('div', { class: 'grow' }, h('div', { class: 'name' }, practiceSample.title), h('div', { class: 'muted' }, sub)),
          h('span', { class: 'tag info' }, 'Start')),
        store.get().user
          ? h('div', { class: 'row', 'aria-disabled': 'true' },
            h('div', { class: 'grow' }, h('div', { class: 'name' }, 'Circuit analysis badge exam'), h('div', { class: 'muted' }, 'Badge exams are coming soon.')),
            h('span', { class: 'tag mute' }, 'Soon'))
          : h('a', { class: 'row', href: '/signin?next=/exams' },
            h('div', { class: 'grow' }, h('div', { class: 'name' }, 'Circuit analysis badge exam'), h('div', { class: 'muted' }, 'Badge exams need an account.')),
            h('span', { class: 'tag info' }, 'Sign in')))));
  return { el, title: 'Exams' };
}
