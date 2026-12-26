// One live question on the landing page, so a visitor can try before choosing anything. Loaded after the first paint.
// Returns false when no approved question is available, so the page offers nothing that leads nowhere.
import { h } from '../core/dom.js';
import { loadCatalog, loadPack } from '../core/catalog.js';
import { isCorrect, prepare } from '../shared/practice.js';
import { choiceBody } from './practice.js';

export default async function sample(box) {
  const { catalog } = await loadCatalog();
  const ids = catalog ? [...new Set(catalog.careers.flatMap((c) => c.required))].slice(0, 4) : [];
  for (const id of ids) {
    const item = (await loadPack(id)).pack?.items.find((it) => it.kind !== 'order');
    if (!item) continue;
    const q = prepare(item, Date.now() >>> 0);
    const out = h('div', { 'aria-live': 'polite' });
    const answers = choiceBody(q, (pick) => {
      const ok = isCorrect(q, pick);
      out.replaceChildren(h('div', { class: 'verdict ' + (ok ? 'ok' : 'no') }, h('b', null, ok ? 'Correct' : 'Not quite'), q.why ? h('p', null, q.why) : null),
        h('a', { class: 'btn sun main-sun', href: '/careers' }, 'Pick a career'));
    });
    box.replaceChildren(h('h2', null, 'Try one now'), h('div', { class: 'q-card' }, h('p', { class: 'q' }, q.stem), q.code ? h('pre', { class: 'pre' }, q.code) : null, answers, out));
    box.hidden = false;
    return true;
  }
  return false;
}
