import { h } from '../core/dom.js';
import { stateTag, penNumber } from '../ui/kit.js';

// Landing: what, which door, what next.
export default function landing() {
  const link = (label, href, cls) => h('a', { class: cls, href }, label);
  const door = (who, ...links) => h('div', null, h('b', null, who), ...links);
  const tryLink = link('Try one question', '/try', 'under');
  const trial = h('section', { class: 'band-sec sample', hidden: true });
  import('./sample.js').then((m) => m.default(trial)).then((found) => { if (!found) tryLink.remove(); }).catch(() => {});
  const el = h('div', { class: 'land' },
    h('header', { class: 'hero' },
      h('div', { class: 'band-row' }, h('div', { class: 'brand' }, 'Skillink'), h('div', { class: 'band-actions' }, link('Sign in', '/signin', 'chip'))),
      h('div', { class: 'hero-grid' },
        h('div', null,
          h('h1', { class: 'rise' }, 'Prove your skills to employers'),
          h('p', { class: 'lead' }, 'Practise free, pass a short online exam, then send one link that shows what you passed.'),
          h('div', { class: 'doors' },
            door('Learning or job hunting', link('Pick a career', '/careers', 'btn sun'), tryLink),
            door('Hiring', link('Check a badge', '/verify', 'btn ghost'), link('Recruiter sign in', '/hire/signin', 'under')))),
        h('div', { class: 'how' },
          h('h2', null, 'How it works'),
          h('ol', { class: 'steps' },
            step(1, 'Practise', 'Free short questions, with the reason for every answer. Works offline.'),
            step(2, 'Pass an exam', 'A short online quiz. No sign-up until you take it.'),
            step(3, 'Share your passport', 'Send a link or print it. An employer checks it without an account.'))))),
    trial,
    h('section', { class: 'band-sec proof scroll-in' },
      h('div', { class: 'passport' },
        h('p', { class: 'muted' }, 'Example passport, not a real person'),
        h('h2', null, 'Amara Okafor'),
        h('div', { class: 'badge-row' }, h('span', { class: 'stamp' }, 'Verified'), h('span', null, 'Python basics')),
        h('div', { class: 'badge-row' }, stateTag('verified'), h('span', null, 'SQL basics')),
        h('div', { class: 'badge-row' }, stateTag('practising'), h('span', null, 'Statistics'))),
      h('div', { class: 'limits' },
        h('h2', null, 'What a badge is, and is not'),
        h('p', null, 'A badge shows how you did on an online quiz taken without a supervisor. It is proof of what you could do on the day, not a degree. Every badge says so.'))),
    h('footer', { class: 'land-foot' }, link('Help', '/help'), link('Sign in', '/signin')));
  return { el, title: 'Prove your skills to employers', paper: 'cream' };
}

const step = (n, title, body) => h('li', { class: null }, penNumber(n), h('div', null, h('b', null, title), h('span', null, body)));

