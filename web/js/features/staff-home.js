import { h } from '../core/dom.js';
import { signOut } from '../core/auth.js';
import { store } from '../core/state.js';
import { band } from '../ui/band.js';

// The staff desk. The review queue and the other tools arrive with chats 4 and 10; until then this page
// confirms who is signed in and gives a way out.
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
  const sheet = h('section', { class: 'sheet' },
    h('h1', null, 'Staff desk'),
    h('p', { class: 'muted' }, `Signed in as ${user ? user.email : 'staff'}, ${label}. Staff sessions end after 12 hours.`),
    h('p', null, 'The question review queue and the other staff tools are being built next.'),
    h('div', { class: 'actions' }, out));
  return { el: h('div', null, band({ slim: true }), sheet), title: 'Staff desk', chrome: false };
}
