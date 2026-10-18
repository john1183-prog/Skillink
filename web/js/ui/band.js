import { h } from '../core/dom.js';

// The ink header used by study screens. `actions` sits top right; `body` goes under the brand.
export function band({ actions = null, slim = false } = {}, ...body) {
  return h('header', { class: slim ? 'band slim' : 'band' },
    h('div', { class: 'band-row' }, h('div', { class: 'brand' }, 'Skillink'), actions && h('div', { class: 'band-actions' }, actions)),
    body);
}
