import { h, fromHTML } from '../core/dom.js';
import { onNavigate } from '../core/router.js';
import { store } from '../core/state.js';

const svg = (d) => `<svg viewBox="0 0 24 24" aria-hidden="true">${d}</svg>`;
const TABS = [
  ['/', 'Home', svg('<path d="M4 11l8-7 8 7v8a1 1 0 0 1-1 1h-4v-6H9v6H5a1 1 0 0 1-1-1z"/>')],
  ['/exams', 'Exams', svg('<rect x="5" y="4" width="14" height="17" rx="2"/><path d="M9 4h6v3H9zM9 14l2 2 4-4"/>')],
  ['/passport', 'Passport', svg('<rect x="4" y="5" width="16" height="14" rx="2"/><circle cx="9.5" cy="11" r="2"/><path d="M14 10h4M14 13h4M7 16h5"/>')],
];

// Staff have no tab bar yet: their tools get a side menu with the review screens (chat 4). A bar with nothing in it stays hidden.
const RECRUITER_TABS = [
  ['/hire', 'Home', svg('<path d="M4 11.5L12 4l8 7.5V20H4z"/><path d="M10 20v-5h4v5"/>')],
  ['/hire/check', 'Check', svg('<path d="M12 3l8 3v6c0 4.5-3.2 8-8 9-4.8-1-8-4.5-8-9V6z"/><path d="M8.5 12l2.5 2.5 4.5-5"/>')],
  ['/settings', 'Account', svg('<circle cx="12" cy="8" r="3.5"/><path d="M5 20c0-3.6 3.1-6 7-6s7 2.4 7 6"/>')],
];

// An approved employer also gets the two screens they work in. Five tabs fit even at 320 px (see .tabbar.five).
const HIRER_TABS = [
  RECRUITER_TABS[0],
  ['/hire/people', 'People', svg('<circle cx="9" cy="8" r="3"/><path d="M3 20c0-3.3 2.7-5.5 6-5.5s6 2.2 6 5.5"/><circle cx="17" cy="9" r="2.5"/><path d="M17 14.5c2.4 0 4 1.7 4 4.5"/>')],
  ['/hire/shortlist', 'Shortlist', svg('<path d="M7 4h10v16l-5-4-5 4z"/>')],
  RECRUITER_TABS[1],
  RECRUITER_TABS[2],
];

export function mountTabbar(nav) {
  let kind = null;
  let links = [];
  const mark = (path) => {
    for (const a of links) {
      const href = a.getAttribute('href');
      const on = href === '/' || href === '/hire' ? path === href : path === href || path.startsWith(href + '/');
      if (on) a.setAttribute('aria-current', 'page');
      else a.removeAttribute('aria-current');
    }
  };
  const paint = () => {
    const { user, employerState } = store.get();
    const role = user?.role;
    const next = role === 'recruiter' ? (employerState === 'approved' ? 'hirer' : 'recruiter') : role === 'reviewer' || role === 'admin' ? 'staff' : 'student';
    if (next === kind) return;
    kind = next;
    links = (next === 'hirer' ? HIRER_TABS : next === 'recruiter' ? RECRUITER_TABS : next === 'staff' ? [] : TABS).map(([href, label, icon]) => h('a', { href }, fromHTML(icon), label));
    nav.classList.toggle('five', next === 'hirer');
    nav.replaceChildren(...links);
    mark(location.pathname);
  };
  paint();
  store.subscribe(paint);
  onNavigate(mark);
}
