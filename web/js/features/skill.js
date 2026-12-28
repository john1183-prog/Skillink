import { h } from '../core/dom.js';
import { band } from '../ui/band.js';
import { loadStudent, skillById } from '../core/student.js';
import { evidence, READY } from '../shared/practice.js';
import { skillState } from '../shared/states.js';
import { stateTag, stateBox, offlineBox } from '../ui/kit.js';

const UTC = 'UTC'; // the check date is a calendar day, not a moment

// Skill page: what it covers, a free learning link, your practice and attempts. Main action follows the state.
export default async function skill({ params }) {
  const s = await loadStudent();
  const shell = (...kids) => h('div', null, band({ slim: true }), h('section', { class: 'sheet' }, ...kids));
  if (!s.catalog) return { el: shell(h('h1', null, 'Skill'), offlineBox('This skill is not on this phone yet.')), title: 'Skill' };
  const k = skillById(s.catalog, params.id);
  if (!k) return { el: shell(h('h1', null, 'Skill not found'), stateBox('empty', 'We could not find that skill', 'It may have been renamed.', h('a', { class: 'btn', href: '/' }, 'Back to Home'))), title: 'Not found' };
  const ev = evidence(s.logs[k.id] ?? []);
  const state = skillState({ ...ev, badge: s.badges?.[k.id] ?? null }, Date.now()); // a badge counts here too
  const pct = ev.accuracy === null ? null : Math.round(ev.accuracy * 100);
  const practiseLabel = state === 'not_started' ? 'Start practising' : 'Practise';
  const el = shell(
    h('a', { class: 'crumbs', href: '/' }, 'Home'),
    h('h1', null, k.name),
    h('div', { class: 'meta' }, stateTag(state)),
    h('p', { style: 'margin-top:12px' }, k.summary),
    h('a', { class: 'btn sun main-sun', href: '/practice/' + k.id }, practiseLabel),
    h('h2', { class: 'sub' }, 'Your practice'),
    ev.answered === 0
      ? h('p', { class: 'muted' }, 'You have not answered anything here yet. Each question gives you the reason for the answer.')
      : h('div', { class: 'fact' }, h('b', null, `${ev.answered} answered`), `. Right in your last ${Math.min(ev.answered, READY.window)}: ${pct}%. `,
        ev.ready ? 'You look ready for the exam. That is advice, not a rule: you can take it any time.' : `Ready shows at ${READY.accuracy * 100}% over ${READY.window} answers. It is advice, not a rule.`),
    h('h2', { class: 'sub' }, 'Badge exam'),
    h('p', { class: 'muted' }, 'You can take it at any time once you sign in. It is graded by us, and a lost connection will not lose your answers.'),
    h('div', { class: 'actions' }, h('a', { class: 'btn ' + (ev.ready ? 'sun' : 'ghost'), href: '/exam/' + k.id }, 'Take the badge exam')),
    k.learn
      ? h('div', { class: 'fact' }, h('b', null, 'Free to learn: '),
        h('a', { class: 'inline', href: k.learn.url, target: '_blank', rel: 'noopener noreferrer' }, k.learn.label),
        h('div', { class: 'muted' }, `A page outside Skillink${k.learn.checked ? `, last checked on ${new Date(k.learn.checked).toLocaleDateString(undefined, { dateStyle: 'long', timeZone: UTC })}` : ''}.`))
      : null);
  return { el, title: k.name };
}
