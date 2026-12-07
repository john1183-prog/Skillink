import { h } from '../core/dom.js';
import { band } from '../ui/band.js';
import { loadStudent } from '../core/student.js';
import { stateTag, stateBox, offlineBox } from '../ui/kit.js';

// Exams: the skills you can verify (your career's first). The exam gate and runner come with chat 7, so for now every
// row leads to the skill page, where practice is the main action.
export default async function exams() {
  const s = await loadStudent();
  const shell = (...kids) => h('div', null, band({ slim: true }), h('section', { class: 'sheet' }, h('h1', null, 'Exams'), ...kids));
  if (!s.catalog) return { el: shell(offlineBox('Skills are not on this phone yet.')), title: 'Exams' };
  const mine = s.rm ? [...s.rm.skills, ...s.rm.preferred] : [];
  const rest = s.catalog.skills.filter((k) => !mine.some((m) => m.id === k.id));
  const row = (k, state) => h('a', { class: 'big-row', href: '/skills/' + k.id }, h('div', { class: 'grow' }, h('b', null, k.name), h('span', { class: 'sub-line' }, k.summary)), state ? stateTag(state) : null);
  const el = shell(
    h('p', { class: 'muted' }, 'Practice works offline and needs no account. Badge exams need internet and an account, and open in an upcoming update.'),
    s.rm ? h('div', { class: 'rows' }, mine.map((k) => row(k, k.state)))
      : stateBox('empty', 'Pick a career first', 'We will show the skills it needs, in the order to learn them.', h('a', { class: 'btn', href: '/careers' }, 'Pick a career')),
    rest.length ? h('h2', { class: 'sub' }, s.rm ? 'More skills' : 'All skills') : null,
    rest.length ? h('div', { class: 'rows' }, rest.map((k) => row(k, null))) : null);
  return { el, title: 'Exams' };
}
