import { h } from '../core/dom.js';
import { staffApi } from '../ui/staff-kit.js';
import { band } from '../ui/band.js';
import { staffNav } from '../ui/staff-nav.js';

const STATUS = { ok: ['Enough', 'good'], floor: ['At the minimum', 'warn'], short: ['Not enough', 'bad'] };

// Questions per skill against the 4-times rule: the exam bank is at least 4 times the length of one exam, never below 3.
export default async function staffReport({ navigate }) {
  const box = h('div', null, h('p', { class: 'muted', role: 'status' }, 'Loading…'));
  const sheet = h('section', { class: 'sheet staff' }, h('h1', null, 'Bank report'), staffNav('/staff/report'), box);
  const res = await staffApi(navigate, '/api/v1/staff/content/report');
  if (!res.ok) box.replaceChildren(h('p', { class: 'err', role: 'alert' }, res.status === 0 ? 'No connection. Try again later.' : res.data?.error?.message || 'Could not load the report.'));
  else {
    const r = res.data;
    box.replaceChildren(
      h('p', null, r.rule),
      h('p', { class: r.ready ? 'good-line' : 'err', role: 'status' }, r.ready ? 'Every skill has at least the minimum.' : 'Some skills do not have enough live exam questions for exams to open.'),
      h('div', { class: 'table-wrap', tabindex: '0', role: 'region', 'aria-label': 'Questions per skill' },
        h('table', { class: 'grid' },
          h('thead', null, h('tr', null, ['Skill', 'Status', 'Live exam', 'Need (4×)', 'Exam length', 'Practice live', 'Waiting', 'Overdue'].map((t) => h('th', { scope: 'col' }, t)))),
          h('tbody', null, r.skills.map((s) => h('tr', null,
            h('th', { scope: 'row' }, s.name),
            h('td', null, h('span', { class: `tag ${STATUS[s.status][1]}` }, s.status === 'short' ? `${STATUS[s.status][0]}, ${s.shortBy} more` : STATUS[s.status][0])),
            h('td', null, String(s.liveExam)), h('td', null, `${s.need} (min ${s.floor})`), h('td', null, String(s.paper)),
            h('td', null, String(s.livePractice)), h('td', null, String(s.waiting)), h('td', null, String(s.overdue))))))));
  }
  return { el: h('div', null, band({ slim: true }), sheet), title: 'Bank report', chrome: false };
}
