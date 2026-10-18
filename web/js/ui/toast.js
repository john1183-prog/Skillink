import { h } from '../core/dom.js';

// Shows a message. With an action it stays until dismissed; otherwise it fades after `ms`.
export function toast(message, { label, run, ms = 4000 } = {}) {
  const box = document.getElementById('toasts');
  if (!box) return () => {};
  const close = () => el.remove();
  const el = h('div', { class: 'toast glass' },
    h('span', null, message),
    label && h('button', { class: 'toast-btn', onclick: () => { close(); if (run) run(); } }, label));
  box.append(el);
  if (!label) setTimeout(close, ms);
  return close;
}
