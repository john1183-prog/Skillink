import { h } from '../core/dom.js';
import { api } from '../core/api.js';
import { deleteAccount, signOut } from '../core/auth.js';
import { store } from '../core/state.js';
import { setEffects } from '../core/effects.js';
import { promptInstall } from '../core/pwa.js';
import { band } from '../ui/band.js';
import { toast } from '../ui/toast.js';

const MODES = [
  ['auto', 'Auto', 'Turns glass blur off on low-memory phones and in data saver.'],
  ['full', 'Full', 'Always use glass blur.'],
  ['reduced', 'Reduced', 'Flat panels. Faster on cheap phones.'],
];

function ago(ms) {
  const s = Math.max(0, Math.round((Date.now() - ms) / 1000));
  if (s < 90) return 'just now';
  if (s < 5400) return `${Math.round(s / 60)} min ago`;
  if (s < 129600) return `${Math.round(s / 3600)} h ago`;
  return `${Math.round(s / 86400)} days ago`;
}

export default async function settings({ navigate }) {
  // Account
  const account = h('div', { class: 'account' });
  const devices = h('div', { class: 'rows' });
  let armed = false;

  async function loadDevices() {
    const res = await api('/api/v1/sessions');
    if (!res.ok) {
      devices.replaceChildren();
      return;
    }
    devices.replaceChildren(...res.data.sessions.map((s) =>
      h('div', { class: 'row' },
        h('div', { class: 'grow' }, h('div', { class: 'name' }, s.label), h('div', { class: 'muted' }, s.current ? 'This device' : `Active ${ago(s.lastSeenAt)}`)),
        s.current ? null : h('button', { class: 'link', type: 'button', onclick: async () => { await api('/api/v1/sessions/' + encodeURIComponent(s.id), { method: 'DELETE' }); loadDevices(); } }, 'Sign out'))));
  }

  function paintAccount(s) {
    if (!s.user) {
      account.replaceChildren(
        h('p', null, "You're using Skillink as a guest. Your progress stays on this device."),
        h('div', { class: 'actions' }, h('a', { class: 'btn', href: '/signin?next=/settings' }, 'Sign in or create an account')));
      devices.replaceChildren();
      return;
    }
    // The server answers with a file; fetching it here keeps a lost session from saving an error message as "my data".
    const save = h('button', { class: 'btn ghost', type: 'button', onclick: async () => {
      const r = await api('/api/v1/me/export');
      if (!r.ok) return toast(r.status === 429 ? 'You can download your data five times a day. Try again tomorrow.' : "Couldn't download right now. Check your connection.");
      const a = h('a', { href: URL.createObjectURL(new Blob([JSON.stringify(r.data, null, 2)], { type: 'application/json' })), download: 'skillink-my-data.json' });
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 4000);
    } }, 'Download my data');
    const remove = h('button', { class: 'btn ghost danger', type: 'button' }, 'Delete my account and data');
    remove.addEventListener('click', async () => {
      if (!armed) {
        armed = true;
        remove.textContent = 'Tap again to delete everything';
        setTimeout(() => { armed = false; remove.textContent = 'Delete my account and data'; }, 5000);
        return;
      }
      const res = await deleteAccount();
      if (res.ok) {
        toast('Your account and data were deleted.');
        navigate('/', { replace: true });
      } else {
        toast("Couldn't delete right now. Check your connection.");
      }
    });
    account.replaceChildren(
      h('p', null, 'Signed in as ', h('strong', null, s.user.email)),
      h('p', { class: 'muted' }, s.user.hasPassword ? 'Password: set' : 'Password: not set. You sign in with an emailed code.'),
      h('div', { class: 'actions' },
        h('a', { class: 'btn ghost', href: '/profile' }, 'Edit profile'),
        h('a', { class: 'btn ghost', href: '/password' }, s.user.hasPassword ? 'Change password' : 'Set a password'),
        h('button', { class: 'btn ghost', type: 'button', onclick: async () => { await signOut(); toast('Signed out.'); } }, 'Sign out')),
      h('h3', { class: 'sub' }, 'Signed-in devices'),
      devices,
      h('div', { class: 'actions' }, save, remove),
      h('p', { class: 'muted' }, 'What we keep and why: ', h('a', { class: 'inline', href: '/privacy' }, 'Privacy'), ' and ', h('a', { class: 'inline', href: '/terms' }, 'Terms'), '.'));
    loadDevices();
  }

  // Glass effects
  const current = store.get().effects;
  const modes = MODES.map(([value, label, hint]) =>
    h('label', { class: 'opt' },
      h('input', { type: 'radio', name: 'effects', checked: current === value, onchange: () => setEffects(value) }),
      h('span', null, h('strong', null, label), h('span', { class: 'muted' }, ' · ' + hint))));

  // App
  const install = h('button', { class: 'btn ghost', onclick: () => promptInstall() }, 'Install app');
  const build = h('span', null, '…');
  fetch('/version.json').then((r) => r.json()).then((v) => { build.textContent = v.build; }).catch(() => { build.textContent = 'dev'; });
  const persisted = h('span', null, '…');
  if (navigator.storage && navigator.storage.persisted) {
    navigator.storage.persisted().then((p) => { persisted.textContent = p ? 'Yes' : 'Not yet'; }).catch(() => { persisted.textContent = 'Unknown'; });
  } else {
    persisted.textContent = 'Unknown';
  }

  const paint = (s) => {
    install.hidden = !s.canInstall;
    if (paint.user !== s.user) {
      paint.user = s.user;
      paintAccount(s);
    }
  };
  paint(store.get());
  const off = store.subscribe(paint);

  const el = h('div', null,
    band({ slim: true }),
    h('section', { class: 'sheet' },
      h('h1', null, 'Settings'),
      h('h2', { class: 'sub' }, 'Account'),
      account,
      h('h2', { class: 'sub' }, 'Glass effects'),
      h('div', { role: 'radiogroup', 'aria-label': 'Glass effects' }, modes),
      h('div', { class: 'actions' }, install),
      h('div', { class: 'rows' },
        h('div', { class: 'row' }, h('div', { class: 'grow' }, 'Build'), h('span', { class: 'tag mute' }, build)),
        h('div', { class: 'row' }, h('div', { class: 'grow' }, 'Offline storage protected'), h('span', { class: 'tag mute' }, persisted)))));
  return { el, title: 'Settings', destroy: off };
}
