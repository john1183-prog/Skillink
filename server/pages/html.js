// Building blocks for the public pages (E7): plain functions that return strings, one escape function, an external stylesheet, no script
// and no inline style. Names come from people, so they are cleaned before they are escaped.
import { gzipSync } from 'node:zlib';

const ENTITY = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
export const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ENTITY[c]);

// Line breaks become spaces; other control characters and the characters that reorder or hide text (right-to-left overrides and
// isolates, marks, the byte order mark) are dropped. Letters, accents, emoji and joiners stay. At most 100 characters.
export function cleanName(raw) {
  const t = String(raw ?? '').replace(/[\t\n\r\v\f\u2028\u2029]+/g, ' ')
    .replace(/[\u0000-\u001f\u007f-\u009f\u061c\u200e\u200f\u202a-\u202e\u2066-\u2069\ufeff]/g, '').replace(/ {2,}/g, ' ').trim();
  return [...t].slice(0, 100).join('');
}
export const shorten = (s, max) => { const c = [...s]; return c.length <= max ? s : c.slice(0, max - 1).join('') + '…'; };

export const fmtDate = (ms) => new Date(ms).toLocaleDateString('en-GB', { timeZone: 'UTC', day: 'numeric', month: 'short', year: 'numeric' });
export const timeTag = (ms) => `<time datetime="${new Date(ms).toISOString().slice(0, 10)}">${fmtDate(ms)}</time>`;

export const PAGE_CSP = "default-src 'none'; style-src 'self'; img-src 'self' data:; form-action 'self'; base-uri 'none'; frame-ancestors 'none'";
const HEADERS = {
  'Content-Type': 'text/html; charset=utf-8', 'Content-Security-Policy': PAGE_CSP, 'X-Robots-Tag': 'noindex, nofollow, noarchive',
  'Referrer-Policy': 'no-referrer', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', Vary: 'Accept-Encoding',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=()', 'Cross-Origin-Opener-Policy': 'same-origin', 'Cross-Origin-Resource-Policy': 'same-origin',
};

// Preview tags (section 15). `og.url` and `og.image` are absolute and come from PUBLIC_URL only; without them the tags are left out.
export function layout({ title, description, og = {}, body, cls = 'pub' }) {
  const m = (attr, key, content) => `<meta ${attr}="${key}" content="${esc(content)}">`;
  const ogTags = [m('property', 'og:site_name', 'Skillink'), m('property', 'og:type', 'website'), m('property', 'og:title', og.title ?? title), m('property', 'og:description', og.description ?? description),
    og.url && m('property', 'og:url', og.url),
    og.image && [m('property', 'og:image', og.image), m('property', 'og:image:width', '1200'), m('property', 'og:image:height', '630'), m('property', 'og:image:alt', 'Skillink, show what you can do')].join(''),
    m('name', 'twitter:card', og.image ? 'summary_large_image' : 'summary'), m('name', 'twitter:title', og.title ?? title), m('name', 'twitter:description', og.description ?? description),
    og.image && m('name', 'twitter:image', og.image)].filter(Boolean).join('');
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${esc(title)}</title>`
    + `${m('name', 'description', description)}<meta name="robots" content="noindex, nofollow">${ogTags}<link rel="stylesheet" href="/css/public.css"></head>`
    + `<body class="${esc(cls)}"><header class="top"><a class="brand" href="/">Skillink</a></header>${body}`
    + '<footer class="foot"><nav aria-label="About these pages"><a href="/verify/how">How verification works</a><a href="/verify/limits">Honest limits</a><a href="/verify">Check a badge</a></nav></footer></body></html>';
}

// Sends a page. Compressed when the browser accepts it (the same bytes give the same compressed bytes, so a dead link stays uniform).
export function sendPage(req, res, status, html, extra = {}) {
  let body = Buffer.from(html, 'utf8');
  const headers = { ...HEADERS, ...extra };
  if (body.length > 1024 && /\bgzip\b/.test(String(req.headers['accept-encoding'] || ''))) { body = gzipSync(body); headers['Content-Encoding'] = 'gzip'; }
  headers['Content-Length'] = body.length;
  res.writeHead(status, headers);
  res.end(req.method === 'HEAD' ? undefined : body);
}
