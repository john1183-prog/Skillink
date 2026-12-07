import { h } from '../core/dom.js';
import { band } from '../ui/band.js';
import { loadStudent } from '../core/student.js';
import { minutesByDay } from '../core/progress.js';
import { radar, bars, figure } from '../ui/charts.js';
import { stateBox, offlineBox } from '../ui/kit.js';

const KIND = { mcq: 'Concepts', calc: 'Calculating', predict: 'Code reading', spot_bug: 'Bug finding', order: 'Ordering' };
const WD = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MIN_N = 3; // fewer answers than this say too little to chart

// Your progress: the skills radar, practice accuracy by topic (the question kinds, E54) and minutes in the last 7 days.
export default async function insights() {
  const now = Date.now();
  const s = await loadStudent(now);
  const shell = (...kids) => h('div', null, band({ slim: true }), h('section', { class: 'sheet' }, h('a', { class: 'crumbs', href: '/' }, 'Home'), h('h1', null, 'Your progress'), ...kids));
  if (!s.catalog) return { el: shell(offlineBox('Your progress is not on this phone yet.')), title: 'Progress' };
  if (!s.rm) return { el: shell(stateBox('empty', 'Pick a career first', 'Your progress is measured against the skills a career needs.', h('a', { class: 'btn', href: '/careers' }, 'Pick a career'))), title: 'Progress' };
  const date = new Date(now).toISOString().slice(0, 10);
  const all = Object.values(s.logs).flat();
  const figs = [];

  const req = s.rm.skills;
  if (req.length >= 3) {
    const items = req.map((k) => ({ name: k.name, held: k.state === 'verified' || k.state === 'expiring' }));
    figs.push(figure({
      title: 'Skills: needed and verified', svg: radar(items), n: req.length, date, source: 'your career and your badges',
      alt: `Skills radar for ${s.rm.career.name}. ${items.filter((i) => i.held).length} of ${items.length} skills are verified.`,
      rows: items.map((it, i) => [`${i + 1}. ${it.name}`, it.held ? 'Verified' : 'Not yet']),
    }));
  }

  const byKind = {};
  for (const a of all) if (a.kind && KIND[a.kind]) (byKind[a.kind] ??= []).push(a.ok);
  const kinds = Object.keys(KIND).filter((k) => byKind[k]);
  if (kinds.length) {
    const rows = kinds.map((k) => ({ k, n: byKind[k].length, pct: Math.round((100 * byKind[k].filter(Boolean).length) / byKind[k].length) }));
    const ok = rows.filter((r) => r.n >= MIN_N);
    figs.push(figure({
      title: 'Practice accuracy by topic', n: all.filter((a) => a.kind).length, date, source: 'your practice answers on this phone (last 60 per skill)',
      svg: bars(ok.map((r) => ({ label: KIND[r.k], value: r.pct, shown: r.pct + '%' })), { max: 100 }),
      alt: 'Share of practice answers right, by question kind. ' + rows.map((r) => `${KIND[r.k]} ${r.n >= MIN_N ? r.pct + ' percent' : 'too few answers'}`).join('. ') + '.',
      rows: rows.map((r) => [KIND[r.k], r.n >= MIN_N ? `${r.pct}% of ${r.n}` : `${r.n} so far, too few to say`]),
    }));
  }

  const days = await minutesByDay(now, 7);
  const total = days.reduce((a, d) => a + d.minutes, 0);
  figs.push(figure({
    title: 'Minutes practised, last 7 days', n: ((k) => `${k} ${k === 1 ? 'day' : 'days'}`)(days.filter((d) => d.minutes > 0).length), date, source: 'time spent on practice questions on this phone',
    svg: bars(days.map((d) => ({ label: WD[new Date(d.day + 'T12:00:00Z').getUTCDay()], value: d.minutes, shown: d.minutes ? d.minutes.toFixed(1) : '0' })), { max: Math.max(5, ...days.map((d) => d.minutes)), unit: ' min' }),
    alt: `Minutes practised each day for the last 7 days, ${total.toFixed(1)} in all.`,
    rows: [['Total', `${total.toFixed(1)} minutes`]],
  }));
  const el = shell(h('p', { class: 'muted' }, 'Everything here comes from your own answers. No streaks and no scores to chase.'), ...figs,
    all.length === 0 ? h('div', { class: 'actions' }, h('a', { class: 'btn sun', href: '/' }, 'Start practising')) : null);
  return { el, title: 'Progress' };
}
