import { h } from '../core/dom.js';

// The row of links at the top of every staff screen. Chat 10 replaces it with the side menu at wide widths.
const LINKS = [['/staff/home', 'Desk'], ['/staff/review', 'Review'], ['/staff/import', 'Import'], ['/staff/report', 'Bank report']];
export function staffNav(active) {
  return h('nav', { class: 'staff-nav', 'aria-label': 'Staff tools' },
    LINKS.map(([href, label]) => h('a', { href, class: href === active ? 'on' : null, 'aria-current': href === active ? 'page' : null }, label)));
}
