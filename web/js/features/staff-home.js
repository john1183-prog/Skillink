import { h } from '../core/dom.js';
import { signOut } from '../core/auth.js';
import { store } from '../core/state.js';
import { band } from '../ui/band.js';
import { api } from '../core/api.js';

// The staff desk: one main button for the work that is waiting, the other content tools, and a way out. The reports
// queue, employers and jobs arrive with chat 10.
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
  const sheet = h('section', { class: 'sheet staff' },
    h('h1', null, 'Staff desk'),
    h('p', { class: 'muted' }, `Signed in as ${user ? user.email : 'staff'}, ${label}. Staff sessions end after 12 hours.`),
    reviewLink,
    h('div', { class: 'actions' }, h('a', { class: 'btn ghost', href: '/staff/import' }, 'Import questions'), h('a', { class: 'btn ghost', href: '/staff/report' }, 'Bank report'), out));
  api('/api/v1/staff/review/next').then((res) => {
    if (res.ok) reviewLink.textContent = res.data.remaining ? `Review the next question (${res.data.remaining} waiting)` : 'Review (nothing waiting for you)';
  });
  return { el: h('div', null, band({ slim: true }), sheet), title: 'Staff desk', chrome: false };
}
