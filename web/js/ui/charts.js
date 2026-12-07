// Plain SVG charts drawn from data (no library). Every chart shows its source, its count (n) and its date, has the
// numbers written beside it, and has a text alternative (design lock, section 4b). Text goes through text nodes.
import { h } from '../core/dom.js';

const NS = 'http://www.w3.org/2000/svg';
const s = (tag, attrs = {}, ...kids) => {
  const el = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
  for (const k of kids) if (k != null) el.append(k);
  return el;
};
// Sizes are in drawing units: each chart's width is chosen so that text is never drawn smaller than 12 px on a 320 px phone.
const text = (x, y, str, anchor = 'middle', size = 15) => s('text', { x, y, 'text-anchor': anchor, 'font-size': size, class: 't' }, document.createTextNode(str));
const clip = (str, n) => (str.length > n ? str.slice(0, n - 1) + '…' : str);

export function figure({ title, alt, svg, rows, source, n, date }) {
  svg.setAttribute('role', 'img');
  svg.setAttribute('aria-label', alt);
  return h('figure', { class: 'figure' }, h('h2', null, title), svg,
    h('ul', null, rows.map(([a, b]) => h('li', null, h('span', null, a), h('b', null, b)))),
    h('figcaption', null, `Source: ${source} · n = ${n} · ${date}`));
}

// Skills radar: the dashed outline is what the career needs, the solid shape is what is verified.
export function radar(items) {
  const cx = 240, cy = 150, R = 108, n = items.length;
  const pt = (i, r) => [cx + r * Math.sin((2 * Math.PI * i) / n), cy - r * Math.cos((2 * Math.PI * i) / n)];
  const poly = (rs) => rs.map((r, i) => pt(i, r).join(',')).join(' ');
  const svg = s('svg', { viewBox: '0 0 480 300' });
  for (const f of [0.5, 1]) svg.append(s('polygon', { points: poly(items.map(() => R * f)), fill: 'none', stroke: '#c9c2ab', 'stroke-width': 1 }));
  items.forEach((_, i) => { const [x, y] = pt(i, R); svg.append(s('line', { x1: cx, y1: cy, x2: x, y2: y, stroke: '#e0d7bf' })); });
  svg.append(s('polygon', { points: poly(items.map(() => R)), fill: 'none', stroke: '#1e3a5f', 'stroke-width': 2, 'stroke-dasharray': '6 5' }));
  svg.append(s('polygon', { points: poly(items.map((it) => (it.held ? R : 5))), fill: 'rgba(47,107,79,.25)', stroke: '#2f6b4f', 'stroke-width': 2.5 }));
  items.forEach((it, i) => {
    const [x, y] = pt(i, R + 22);
    // Axes are numbered, and the list beside the chart gives each number its name, so the labels stay large on a small phone.
    svg.append(text(x, y + 9, String(i + 1), Math.abs(x - cx) < 8 ? 'middle' : x > cx ? 'start' : 'end', 28));
  });
  return svg;
}

// Horizontal bars with the value written at the end of each bar.
export function bars(items, { max, unit = '', width = 380, rowH = 36, labelW = 150 }) {
  const svg = s('svg', { viewBox: `0 0 ${width} ${items.length * rowH + 6}` });
  items.forEach((it, i) => {
    const y = i * rowH + 4, w = max > 0 ? Math.max(0, ((width - labelW - 104) * it.value) / max) : 0;
    svg.append(text(labelW - 8, y + 22, clip(it.label, 12), 'end', 22));
    svg.append(s('rect', { x: labelW, y: y + 6, width: Math.max(w, it.value > 0 ? 2 : 0), height: 20, rx: 4, fill: '#1e3a5f' }));
    svg.append(text(labelW + w + 6, y + 22, it.shown + unit, 'start', 22));
  });
  return svg;
}
