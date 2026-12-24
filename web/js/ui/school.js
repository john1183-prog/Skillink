import { h } from '../core/dom.js';
import { api } from '../core/api.js';
import { loadUser } from '../core/auth.js';
import { toast } from './toast.js';

const LEVEL = 'Your badges say “School email verified”.';

// The school address on the account screen (E140). Saving reloads the account, which repaints the screen around this.
export function schoolEmail(user) {
  const box = h('div', null);
  const error = h('p', { class: 'err', role: 'alert' });
  const fail = (r) => { error.textContent = r.data?.error?.message || 'That did not work. Check your connection and try again.'; };
  const field = (id, label, props) => {
    const input = h('input', { id, name: id, required: true, ...props });
    return { input, el: h('div', { class: 'field' }, h('label', { for: id }, label), input) };
  };
  // One button, one request at a time.
  const form = (row, label, send) => {
    const button = h('button', { class: 'btn ghost', type: 'submit' }, label);
    return h('form', { novalidate: true, onsubmit: async (e) => {
      e.preventDefault();
      error.textContent = '';
      button.disabled = true;
      await send();
      button.disabled = false;
    } }, row.el, h('div', { class: 'actions' }, button));
  };
  const saved = async (message) => { await loadUser(); toast(message); };

  function askCode(address) {
    const code = field('school-code', `6-digit code sent to ${address}`, { inputmode: 'numeric', autocomplete: 'one-time-code', maxlength: '6' });
    box.replaceChildren(form(code, 'Confirm', async () => {
      const r = await api('/api/v1/me/school-email/verify', { method: 'POST', body: { code: code.input.value.trim() } });
      if (r.ok) return saved('School address verified.');
      fail(r);
    }), h('button', { class: 'link', type: 'button', onclick: askAddress }, 'Use a different address'), error);
    code.input.focus();
  }
  function askAddress() {
    const address = field('school-email', 'School email', { type: 'email', autocomplete: 'email', autocapitalize: 'none', maxlength: '254' });
    error.textContent = '';
    box.replaceChildren(
      h('p', { class: 'muted' }, 'Add your school address to show “School email verified” on your badges. Nobody else sees the address.'),
      form(address, 'Send code', async () => {
        const email = address.input.value.trim();
        const r = await api('/api/v1/me/school-email', { method: 'POST', body: { email } });
        if (r.ok) return askCode(email);
        fail(r);
      }), error);
  }

  if (user.schoolEmail) {
    box.replaceChildren(h('p', null, 'School email: ', h('strong', null, user.schoolEmail), '. ', LEVEL),
      h('button', { class: 'link', type: 'button', onclick: async () => {
        const r = await api('/api/v1/me/school-email', { method: 'DELETE' });
        if (r.ok) return saved('School address removed.');
        fail(r);
      } }, 'Remove school address'), error);
  } else if (user.identityLevel === 'school_email') box.replaceChildren(h('p', null, 'You sign in with a school address. ', LEVEL));
  else askAddress();
  return box;
}
