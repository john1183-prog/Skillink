import { h } from '../core/dom.js';
import { store } from '../core/state.js';
import { band } from '../ui/band.js';

export default async function help() {
  const q = (title, ...body) => h('div', null, h('h2', null, title), ...body.map((t) => h('p', null, ...[].concat(t))));
  const recruiter = store.get().user?.role === 'recruiter';
  const topics = recruiter ? [
    q('After you join', 'A person at Skillink checks your details and emails you the answer. The status page shows whether we are checking, need more from you, approved your account, did not approve it, or suspended it. If we need more, read our note and update the form. If your account is not approved or is suspended, read the reason and use Email us if you need to contact us. While we are checking, you can change your details. After approval, your company name, website and CAC number are fixed; you can still change what you hire for and your job title.'),
    q('Why we ask for a CAC number', 'If you sign up with a free email address such as Gmail or Yahoo, we need your CAC registration number as part of the company check.'),
    q('Check a passport', 'Paste the link or badge code the person gave you. You do not need approval to check it. Recent checks stay in your account for 12 months, and only you can see them. If a link has expired or is not valid, we will tell you.'),
    q('What a badge proves', 'A badge shows that someone passed an online quiz. Nobody watched them take it, and their identity is based on their email or school email. A badge is not proof that a person took a supervised exam.'),
    q('Your data', 'Under Account, you can download your data or delete your account.'),
    q('Contact us', 'Email skillink01@gmail.com if you need help.'),
  ] : [
    q('Signing in', 'Enter your email and we send a 6-digit code. It works for 10 minutes. If nothing arrives in a minute, check your spam folder, then ask for a new code.'),
    q('Passwords', 'A password is optional. If you set one, use at least 15 characters. A few ordinary words strung together work well.'),
    q('No signal', 'Practice works offline. Signing in and sharing need a connection.'),
    q('A result on hold', 'Now and then a result waits for a person to look at it. You can reply, and a person writes the reason for what they decide. Once a result is final you have 14 days to contest it.'),
    q('Your data', 'In Settings you can download everything we hold about you, or delete your account.', ['Read ', h('a', { class: 'inline', href: '/verify/how' }, 'how a badge is checked'), '.']),
    q('Recruiters', 'Use the recruiter sign-in with your work email. You can check a passport without an account.'),
  ];
  const sheet = h('section', { class: 'sheet' },
    h('h1', null, 'Help'),
    ...topics,
    h('div', null, h('h2', null, 'Still stuck?'), h('p', null, 'Email us at ', h('a', { class: 'inline', href: 'mailto:skillink01@gmail.com' }, 'skillink01@gmail.com'), ' and say what you were trying to do.')),
    h('div', { class: 'actions' }, h('a', { class: 'btn ghost', href: '/' }, 'Back to Home')));
  const el = h('div', null, band({ slim: true }), sheet);
  return { el, title: 'Help' };
}
