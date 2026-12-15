import { h } from '../core/dom.js';
import { store } from '../core/state.js';

// The links on every staff screen: a row on a phone, a menu down the left side from 1024 px wide. Reviewers see the content tools;
// administrators also see employers, jobs, withdrawing a badge and the audit log (the server enforces the same split).
const LINKS = [['/staff/home', 'Desk'], ['/staff/queue', 'Queue'], ['/staff/review', 'Review'], ['/staff/import', 'Import'], ['/staff/report', 'Bank report']];
const ADMIN = [['/staff/employers', 'Employers'], ['/staff/jobs', 'Jobs'], ['/staff/revoke', 'Withdraw a badge'], ['/staff/audit', 'Audit log']];
export function staffNav(active) {
  const user = store.get().user;
  const links = user && user.role === 'admin' ? [...LINKS, ...ADMIN] : LINKS;
  return h('nav', { class: 'staff-nav', 'aria-label': 'Staff tools' },
    links.map(([href, label]) => h('a', { href, class: href === active ? 'on' : null, 'aria-current': href === active ? 'page' : null }, label)));
}
