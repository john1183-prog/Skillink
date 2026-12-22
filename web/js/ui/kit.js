// Small shared pieces for the learning screens: the four states every screen has, skill state tags, pen strokes.
// Static markup only; anything dynamic goes through text nodes (E12).
import { h, fromHTML } from '../core/dom.js';

const svg = (inner, cls = '') => fromHTML(`<svg class="${cls}" width="18" height="18" viewBox="0 0 24 24" aria-hidden="true">${inner}</svg>`);
const ICON = {
  verified: '<circle cx="12" cy="12" r="11" fill="#2f6b4f"/><path d="M7 12.5l3.2 3L17 9" fill="none" stroke="#f6f1e4" stroke-width="2.4"/>',
  expiring: '<circle cx="12" cy="12" r="10" fill="none" stroke="#8a5a0b" stroke-width="2.4"/><path d="M12 6v6l4 2" fill="none" stroke="#8a5a0b" stroke-width="2.4"/>',
  expired: '<circle cx="12" cy="12" r="10" fill="none" stroke="#8a5a0b" stroke-width="2.4" stroke-dasharray="3 3"/><path d="M8 8l8 8M16 8l-8 8" stroke="#8a5a0b" stroke-width="2.4"/>',
  ready: '<circle cx="12" cy="12" r="10" fill="none" stroke="#1e3a5f" stroke-width="2.4"/><circle cx="12" cy="12" r="5" fill="#1e3a5f"/>',
  practising: '<circle cx="12" cy="12" r="10" fill="none" stroke="#1e3a5f" stroke-width="2.4"/><path d="M12 2a10 10 0 0 1 0 20z" fill="#1e3a5f"/>',
  revoked: '<circle cx="12" cy="12" r="10" fill="none" stroke="#9b2c2c" stroke-width="2.4"/><path d="M7 12h10" stroke="#9b2c2c" stroke-width="2.4"/>',
  not_started: '<circle cx="12" cy="12" r="10" fill="none" stroke="#5b6475" stroke-width="2.4" stroke-dasharray="2 4"/>',
};
export const STATE_LABEL = { not_started: 'Not started', practising: 'Practising', ready: 'Ready for the exam', verified: 'Verified', expiring: 'Expiring soon', expired: 'Expired', revoked: 'Revoked' };
export const BADGE_WORD = { valid: 'Verified', expiring: 'Expiring soon', expired: 'Expired', revoked: 'Revoked', superseded: 'Replaced', unchecked: 'Could not be checked' };
export const BADGE_TAG = { valid: 'verified', expiring: 'expiring', expired: 'expired', revoked: 'revoked' };

// The icon shape differs for every state, so colour is never the only signal.
export const stateTag = (state, label = STATE_LABEL[state] ?? 'Not started') => h('span', { class: 'state ' + state }, svg(ICON[state] ?? ICON.not_started), label);

// The four states of a screen: loading, empty, error, offline. Each says what happened and what to do next.
export const loading = (lines = 3) => h('div', { class: 'state-box', role: 'status', 'aria-label': 'Loading' }, Array.from({ length: lines }, () => h('div', { class: 'skeleton' })));
export const stateBox = (kind, title, body, ...actions) =>
  h('div', { class: 'state-box ' + kind, role: kind === 'error' ? 'alert' : 'status' }, h('h2', null, title), h('p', null, body), actions.length ? h('div', { class: 'actions' }, actions) : null);
export const offlineBox = (what, then = 'Connect to the internet once and it will be kept on this phone.') => stateBox('offline', 'You are offline', `${what} ${then}`, h('button', { class: 'btn', onclick: () => location.reload() }, 'Try again'));
export const errorBox = (what) => stateBox('error', 'That did not work', `${what} Try again, and if it keeps happening use Help.`, h('button', { class: 'btn', onclick: () => location.reload() }, 'Try again'), h('a', { class: 'btn ghost', href: '/help' }, 'Help'));

// A hand-drawn circle or tick that draws itself once (stroke only; reduced motion turns the drawing off).
export const PEN_CIRCLE = 'M22 4C11 3 3 12 4 23c1 11 11 18 21 16 10-2 16-11 15-20C39 9 30 3 20 5';
// A step number inside a pen-drawn circle; the circle draws itself once. n is a trusted digit.
export const penNumber = (n) => fromHTML(`<svg class="pen num" width="44" height="44" viewBox="0 0 44 44" aria-hidden="true"><path d="${PEN_CIRCLE}" pathLength="1" fill="none" stroke="#1e3a5f" stroke-width="2.6" stroke-linecap="round"/><text x="22" y="29" text-anchor="middle" font-family="Georgia, serif" font-size="20" font-style="italic" fill="#1b2230">${Number(n)}</text></svg>`);
