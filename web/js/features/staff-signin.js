import { h } from '../core/dom.js';
import { loadUser, staffCode, staffPassword } from '../core/auth.js';
import { store } from '../core/state.js';
import { band } from '../ui/band.js';
import { passwordField } from '../ui/fields.js';
import { STAFF_ROLES, landingFor } from '../shared/roles.js';

const MESSAGES = {
  invalid_credentials: 'Email or password is not right.',
  too_many_attempts: 'Too many wrong tries. Wait a few minutes.',
  rate_limited: 'Too many tries. Wait a few minutes.',
  mail_failed: "We couldn't send the email. Try again in a moment.",
  invalid_code: 'That code is not right, or it has expired. Go back and enter your password again.',
};
const explain = (res) => {
  if (res.status === 0) return "You're offline. Staff sign-in needs a connection.";
  return MESSAGES[res.data && res.data.error && res.data.error.code] || 'Something went wrong. Try again.';
};
// Only staff paths, so a crafted link cannot send anyone elsewhere after signing in.
const safeNext = (n) => (n && /^\/staff\/[A-Za-z0-9/_-]*$/.test(n) ? n : null);

// The hidden staff door: password, then the emailed code. It never remembers the email on the device.
export default async function staffSignin({ query, navigate }) {
  // Staff are not remembered on the device, so ask the server whether a staff session is already open.
  if (!store.get().user) await loadUser();
  const user = store.get().user;
  if (user && STAFF_ROLES.includes(user.role)) {
    navigate(landingFor(user), { replace: true });
    return { el: h('div'), title: 'Staff' };
  }
  const meta = document.head.appendChild(h('meta', { name: 'robots', content: 'noindex, nofollow' }));
  const root = h('section', { class: 'sheet auth' });
  let email = '';

  function stepPassword(message = '') {
    const emailEl = h('input', {
      id: 'email', type: 'email', name: 'email', autocomplete: 'username', inputmode: 'email', autocapitalize: 'none',
      spellcheck: 'false', required: true, enterkeyhint: 'next', value: email,
    });
    const pw = passwordField({ id: 'password', label: 'Password', autocomplete: 'current-password' });
    const err = h('p', { class: 'err', role: 'alert' }, message);
    const button = h('button', { class: 'btn', type: 'submit' }, 'Continue');
    root.replaceChildren(
      h('h1', null, 'Staff sign in'),
      h('p', { class: 'muted' }, 'Enter your password. We then email you a code.'),
      h('form', {
        onsubmit: async (e) => {
          e.preventDefault();
          email = emailEl.value.trim();
          button.disabled = true;
          button.textContent = 'Checking…';
          err.textContent = '';
          const res = await staffPassword(email, pw.input.value);
          const justSent = res.data && res.data.error && res.data.error.code === 'cooldown';
          if (res.ok || justSent) return stepCode(justSent ? 'A code was just sent. Enter it below.' : '');
          err.textContent = explain(res);
          button.disabled = false;
          button.textContent = 'Continue';
          pw.input.value = '';
          pw.input.focus();
        },
      }, h('div', { class: 'field' }, h('label', { for: 'email' }, 'Email'), emailEl), pw.el, button, err));
    (email ? pw.input : emailEl).focus();
  }

  function stepCode(note = '') {
    const input = h('input', {
      id: 'code', class: 'code', name: 'code', type: 'text', inputmode: 'numeric', autocomplete: 'one-time-code',
      pattern: '[0-9]*', maxlength: '6', 'aria-label': '6-digit code', placeholder: '······',
    });
    const err = h('p', { class: 'err', role: 'alert' }, note);
    let busy = false;
    async function submit() {
      if (busy || !/^\d{6}$/.test(input.value)) return;
      busy = true;
      err.textContent = '';
      input.disabled = true;
      const res = await staffCode(email, input.value);
      if (res.ok) return navigate(safeNext(query.get('next')) || landingFor(res.data.user), { replace: true });
      err.textContent = explain(res);
      busy = false;
      input.disabled = false;
      input.value = '';
      input.focus();
    }
    input.addEventListener('input', () => {
      input.value = input.value.replace(/\D/g, '').slice(0, 6);
      if (input.value.length === 6) submit();
    });
    root.replaceChildren(
      h('h1', null, 'Check your email'),
      h('p', { class: 'muted' }, `We sent a 6-digit code to ${email}. It works for 10 minutes.`),
      h('form', { onsubmit: (e) => { e.preventDefault(); submit(); } }, input, err),
      h('div', { class: 'links' }, h('button', { class: 'link', type: 'button', onclick: () => stepPassword() }, 'Back')));
    input.focus();
  }

  stepPassword();
  return { el: h('div', null, band({ slim: true }), root), title: 'Staff sign in', chrome: false, destroy: () => meta.remove() };
}
