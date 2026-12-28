import { h } from '../core/dom.js';
import { band } from '../ui/band.js';

export default async function notFound() {
  // The server writes these pages itself. Arriving here means this copy of the site has no server (a static preview).
  const server = /^\/(p|b|verify)(\/|$)/.test(location.pathname);
  const el = h('div', null, band({ slim: true }), h('section', { class: 'sheet' },
    h('h1', null, server ? 'Not available on this preview' : 'Page not found'),
    h('p', { class: 'muted' }, server ? 'Checking a badge or passport needs the Skillink server, which this copy of the site does not have.' : 'That address does not lead anywhere in Skillink.'),
    h('div', { class: 'actions' }, h('a', { class: 'btn', href: '/' }, 'Home'))));
  return { el, title: 'Not found' };
}
