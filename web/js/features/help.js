import { h } from '../core/dom.js';
import { band } from '../ui/band.js';

export default async function help() {
  const q = (title, ...body) => h('div', null, h('h2', null, title), ...body.map((t) => h('p', null, ...[].concat(t))));
  const sheet = h('section', { class: 'sheet' },
    h('h1', null, 'Help'),
    q('Signing in', 'Enter your email and we send a 6-digit code. It works for 10 minutes. If nothing arrives in a minute, check your spam folder, then ask for a new code.'),
    q('Passwords', 'A password is optional. If you set one, use at least 15 characters. A few ordinary words strung together work well.'),
    q('No signal', 'Practice works offline. Signing in and sharing need a connection.'),
    q('A result on hold', 'Now and then a result waits for a person to look at it. You can reply, and a person writes the reason for what they decide. Once a result is final you have 14 days to contest it.'),
    q('Your data', 'In Settings you can download everything we hold about you, or delete your account.', ['Read ', h('a', { class: 'inline', href: '/verify/how' }, 'how a badge is checked'), ', ', h('a', { class: 'inline', href: '/privacy' }, 'Privacy'), ' and ', h('a', { class: 'inline', href: '/terms' }, 'Terms'), '.']),
    q('Recruiters', 'Use the recruiter sign-in with your work email. You can check a passport without an account.'),
    h('div', null, h('h2', null, 'Still stuck?'), h('p', null, 'Email us at ', h('a', { class: 'inline', href: 'mailto:skillink01@gmail.com' }, 'skillink01@gmail.com'), ' and say what you were trying to do.')),
    h('div', { class: 'actions' }, h('a', { class: 'btn ghost', href: '/' }, 'Back to Home')));
  const el = h('div', null, band({ slim: true }), sheet);
  return { el, title: 'Help' };
}
