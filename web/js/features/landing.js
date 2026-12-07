import { h } from '../core/dom.js';
import { stateTag, penNumber } from '../ui/kit.js';

// Landing (web visitor): the promise, how it works, an example passport, honest limits. Needs no data, so it paints at once.
export default function landing() {
  const note = (label, href, cls) => h('a', { class: 'btn ' + cls, href }, label);
  const el = h('div', { class: 'land' },
    h('header', { class: 'hero' },
      h('div', { class: 'band-row' }, h('div', { class: 'brand' }, 'Skillink'),
        h('div', { class: 'band-actions' }, h('a', { class: 'chip', href: '/signin' }, 'Sign in'), h('a', { class: 'chip', href: '/help' }, 'Help'))),
      h('div', { class: 'hero-grid' },
        h('div', null,
          h('h1', { class: 'rise' }, 'Show what you can ', h('span', { class: 'nw' }, h('span', { class: 'mark' }, 'do'), '.')),
          h('p', { class: 'lead rise', style: '--i:1' }, 'Practise free on your phone, even offline. Take a short exam when you are ready. Share a passport that an employer can check in seconds.'),
          h('div', { class: 'actions rise', style: '--i:2' },
            note('Pick a career', '/careers', 'sun'),
            note('Try one question', '/try', 'ghost'))),
        h('div', { class: 'passport float rise', style: '--i:3' },
          h('div', { class: 'tape' }),
          h('div', { class: 'eyebrow' }, 'Example passport · sample data'),
          h('h2', null, 'Amara Okafor'),
          h('div', { class: 'badge-row' }, h('span', { class: 'stamp' }, 'Verified'), h('span', null, 'Python basics')),
          h('div', { class: 'badge-row' }, stateTag('verified'), h('span', null, 'SQL basics')),
          h('div', { class: 'badge-row' }, stateTag('practising'), h('span', null, 'Statistics')),
          h('p', { class: 'muted' }, 'Proof level: online quiz, not supervised.')))),
    h('section', { class: 'band-sec scroll-in' },
      h('h2', null, 'Three steps, no sign-up first'),
      h('ol', { class: 'steps' },
        step(1, 'Pick a career', 'Choose from a short list, or answer ten quick questions and we will suggest one.'),
        step(2, 'Practise', 'Short questions with a reason for every answer. Free, and it works with no internet.'),
        step(3, 'Verify and share', 'Take an exam when you are ready. Share your passport by WhatsApp, link or print.'))),
    h('section', { class: 'band-sec scroll-in' },
      h('div', { class: 'limits' },
        h('h2', null, 'What a badge is, and is not'),
        h('p', null, 'A Skillink badge shows how you did on an online quiz, taken without a supervisor. It is proof of what you could do on the day, not a degree. Every badge says so, and employers can see the proof level.'))),
    h('footer', { class: 'land-foot' },
      h('a', { href: '/help' }, 'Help'), h('a', { href: '/hire/signin' }, 'Hiring? Sign in as a recruiter'), h('a', { href: '/signin' }, 'Sign in')));
  return { el, title: 'Show what you can do', paper: 'cream' };
}

const step = (n, title, body) => h('li', { class: 'rise scroll-in' }, penNumber(n), h('div', null, h('b', null, title), h('span', null, body)));

