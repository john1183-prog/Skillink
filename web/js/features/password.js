import { h } from '../core/dom.js';
import { changePassword } from '../core/auth.js';
import { store } from '../core/state.js';
import { band } from '../ui/band.js';
import { passwordField } from '../ui/fields.js';
import { toast } from '../ui/toast.js';

// Set or change the password from Settings.
export default async function password({ navigate }) {
  const user = store.get().user;
  if (!user) {
    navigate('/signin?next=/password', { replace: true });
    return { el: h('div'), title: 'Password' };
  }
  const current = user.hasPassword ? passwordField({ id: 'current', label: 'Current password', autocomplete: 'current-password' }) : null;
  const next = passwordField({
    id: 'new', label: user.hasPassword ? 'New password' : 'Password', autocomplete: 'new-password',
    hint: 'At least 15 characters. A few ordinary words work well.',
  });
  const err = h('p', { class: 'err', role: 'alert' });
  const button = h('button', { class: 'btn', type: 'submit' }, 'Save password');
  const form = h('form', {
    onsubmit: async (e) => {
      e.preventDefault();
      button.disabled = true;
      err.textContent = '';
      const res = await changePassword(next.input.value, current ? current.input.value : undefined);
      if (res.ok) {
        toast('Password saved.');
        navigate('/settings', { replace: true });
        return;
      }
      err.textContent = res.status === 0 ? "You're offline. Connect to the internet to change your password."
        : (res.data && res.data.error && res.data.error.message) || 'Something went wrong. Please try again.';
      button.disabled = false;
    },
  }, current && current.el, next.el, button, err);

  const el = h('div', null,
    band({ slim: true }),
    h('section', { class: 'sheet' },
      h('h1', null, user.hasPassword ? 'Change password' : 'Set a password'),
      h('p', { class: 'muted' }, user.hasPassword
        ? 'Changing it signs your other devices out. Forgot the current one? Sign out and choose Forgot password.'
        : 'Optional. With a password you can sign in faster, and an emailed code always still works.'),
      form));
  return { el, title: 'Password', focus: () => (current || next).input };
}
