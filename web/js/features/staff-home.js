import { h } from '../core/dom.js';
import { signOut } from '../core/auth.js';
import { store } from '../core/state.js';
import { band } from '../ui/band.js';
import { api } from '../core/api.js';
import { staffNav } from '../ui/staff-nav.js';

// The staff desk: the work that is waiting, the tools by role in the menu, and a way out.
export default async function staffHome({ navigate }) {
  const user = store.get().user;
  const label = user && user.role === 'admin' ? 'administrator' : 'reviewer';
  const out = h('button', {
    class: 'btn ghost', type: 'button',
    onclick: async () => {
      out.disabled = true;
      await signOut();
      navigate('/staff', { replace: true });
    },
  }, 'Sign out');
  const reviewLink = h('a', { class: 'btn main', href: '/staff/review' }, 'Review the next question');
  const queueLink = h('a', { class: 'btn', href: '/staff/queue' }, 'Reports, holds and contests');
  const sheet = h('section', { class: 'sheet staff' },
    h('h1', null, 'Staff desk'),
    h('p', { class: 'muted' }, `Signed in as ${user ? user.email : 'staff'}, ${label}. A staff session ends after 12 hours, or 30 minutes without use.`),
    staffNav('/staff/home'),
    h('div', { class: 'stack' }, reviewLink, queueLink),
    h('div', { class: 'actions' }, out));
  api('/api/v1/staff/review/next').then((res) => {
    if (res.ok) reviewLink.textContent = res.data.remaining ? `Review the next question (${res.data.remaining} waiting)` : 'Review (nothing waiting for you)';
  });
  api('/api/v1/staff/queue').then((res) => {
    if (res.ok) { const c = res.data.counts; const n = c.report + c.hold + c.contest; queueLink.textContent = n ? `Reports, holds and contests (${n} waiting)` : 'Reports, holds and contests (nothing waiting)'; }
  });
  return { el: h('div', null, band({ slim: true }), sheet), title: 'Staff desk', chrome: false };
}
