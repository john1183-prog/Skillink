import { h, fromHTML } from '../core/dom.js';
import { onNavigate } from '../core/router.js';

const svg = (d) => `<svg viewBox="0 0 24 24" aria-hidden="true">${d}</svg>`;
const TABS = [
  ['/', 'Home', svg('<path d="M4 11l8-7 8 7v8a1 1 0 0 1-1 1h-4v-6H9v6H5a1 1 0 0 1-1-1z"/>')],
  ['/learn', 'Learn', svg('<path d="M4 5a2 2 0 0 1 2-2h13v14H6a2 2 0 0 0-2 2zM4 19a2 2 0 0 0 2 2h13v-4"/>')],
  ['/exams', 'Exams', svg('<rect x="5" y="4" width="14" height="17" rx="2"/><path d="M9 4h6v3H9zM9 14l2 2 4-4"/>')],
  ['/passport', 'Passport', svg('<rect x="4" y="5" width="16" height="14" rx="2"/><circle cx="9.5" cy="11" r="2"/><path d="M14 10h4M14 13h4M7 16h5"/>')],
];

export function mountTabbar(nav) {
  const links = TABS.map(([href, label, icon]) => h('a', { href }, fromHTML(icon), label));
  nav.replaceChildren(...links);
  onNavigate((path) => {
    for (const a of links) {
      const href = a.getAttribute('href');
      const on = href === '/' ? path === '/' : path === href || path.startsWith(href + '/');
      if (on) a.setAttribute('aria-current', 'page');
      else a.removeAttribute('aria-current');
    }
  });
}
