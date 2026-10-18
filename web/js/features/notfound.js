import { h } from '../core/dom.js';

export default async function notFound() {
  const el = h('section', { class: 'sheet', style: 'margin-top:24px' },
    h('h1', null, 'Page not found'),
    h('p', { class: 'muted' }, 'That address does not lead anywhere in Skillink.'),
    h('div', { class: 'actions' }, h('a', { class: 'btn', href: '/' }, 'Home')));
  return { el, title: 'Not found' };
}
