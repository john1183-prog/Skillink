import { h } from '../core/dom.js';

// A password input with a Show/Hide button. Password managers and phone keyboards key off
// `autocomplete`: 'current-password' to sign in, 'new-password' when choosing one.
export function passwordField({ id, label, autocomplete, hint }) {
  const input = h('input', {
    id, name: id, type: 'password', autocomplete, required: true, autocapitalize: 'none', spellcheck: 'false', maxlength: '128',
  });
  const toggle = h('button', { class: 'reveal', type: 'button', 'aria-label': 'Show password', 'aria-pressed': 'false' }, 'Show');
  toggle.addEventListener('click', () => {
    const show = input.type === 'password';
    input.type = show ? 'text' : 'password';
    toggle.textContent = show ? 'Hide' : 'Show';
    toggle.setAttribute('aria-label', show ? 'Hide password' : 'Show password');
    toggle.setAttribute('aria-pressed', String(show));
  });
  const el = h('div', { class: 'field' },
    h('label', { for: id }, label),
    h('div', { class: 'pw' }, input, toggle),
    hint ? h('span', { class: 'muted' }, hint) : null);
  return { el, input };
}
