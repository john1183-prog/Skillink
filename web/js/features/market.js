import { h } from '../core/dom.js';
import { band } from '../ui/band.js';
import { bars, figure } from '../ui/charts.js';
import { loading, stateBox } from '../ui/kit.js';
import { context, openJobs, careersFor } from './jobs.js';

// Market at a glance: counted from the open listings and nothing else. No salary or demand figures.
export default async function market() {
  const sheet = h('section', { class: 'sheet' }, loading());
  const el = h('div', null, band({ slim: true }), sheet);
  const show = (...kids) => sheet.replaceChildren(h('a', { class: 'crumbs', href: '/jobs' }, 'All opportunities'), h('h1', null, 'Market at a glance'), ...kids);
  const failed = () => show(stateBox('offline', 'Could not load the listings', 'Connect to the internet and try again.', h('button', { class: 'btn', type: 'button', onclick: () => location.reload() }, 'Try again')));

  async function load() {
    const c = await context(false);
    const items = c && await openJobs(c);
    if (!items) return failed();
    if (!items.length) return show(h('p', { class: 'muted' }, 'No open jobs yet, so there is nothing to count.'));
    const date = new Date().toISOString().slice(0, 10);
    const chart = (title, counts) => {
      const top = counts.filter(([, n]) => n).sort((a, b) => b[1] - a[1]).slice(0, 8);
      if (!top.length) return ''; // no career asks for any of these skills yet
      return figure({
        title, n: items.length, date, source: 'open listings on Skillink', rows: top.map(([name, n]) => [name, String(n)]),
        svg: bars(top.map(([label, value]) => ({ label, value, shown: String(value) })), { max: top[0][1] }),
        alt: `${title}. ${top.map(([name, n]) => `${name}: ${n}`).join('. ')}.`,
      });
    };
    show(h('p', { class: 'muted' }, 'Counted from the jobs listed here now. It is not the whole job market.'),
      chart('Skills asked for', c.catalog.skills.map((s) => [s.name, items.filter((j) => j.requiredSkillIds.includes(s.id)).length])),
      chart('Listings by career', c.catalog.careers.map((k) => [k.name, items.filter((j) => careersFor(j, c).includes(k)).length])));
  }
  load();
  return { el, title: 'Market at a glance' };
}
