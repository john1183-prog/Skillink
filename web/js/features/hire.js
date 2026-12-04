import { h } from '../core/dom.js';
import { band } from '../ui/band.js';
import { store } from '../core/state.js';

// The recruiter workspace. Checking a passport and searching arrive with the employer screens;
// until then this page says so plainly and points at what works today.
export default async function hire() {
  const user = store.get().user;
  const sheet = h('section', { class: 'sheet' },
    h('h1', null, 'Recruiter workspace'),
    h('p', { class: 'muted' }, `Signed in as ${user ? user.email : 'a recruiter'}.`),
    h('p', null, 'Checking a passport and searching verified graduates are being built next. You will be able to check a passport straight away, and to search once your employer is approved.'),
    h('div', { class: 'actions' }, h('a', { class: 'btn ghost', href: '/help' }, 'Help')));
  const el = h('div', null, band({ slim: true }), sheet);
  return { el, title: 'Recruiter workspace' };
}
