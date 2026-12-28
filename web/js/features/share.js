// Share: choose badges and how long the link works, make the link, send it on WhatsApp or copy it, and take any link
// back with one tap. From a result it is Share, Create link, WhatsApp: three taps.
import { h } from '../core/dom.js';
import { api } from '../core/api.js';
import { band } from '../ui/band.js';
import { errorBox, loading, offlineBox, stateBox } from '../ui/kit.js';
import { toast } from '../ui/toast.js';
import { loadCatalog } from '../core/catalog.js';
import { DEFAULT_EXPIRY_DAYS, EXPIRY_CHOICES, absoluteUrl, linkLine, printPath, qrPath, shareText, sharable, whatsappUrl } from '../shared/badges.js';

const ERR = {
  no_badges: 'Choose at least one badge that is still current.',
  bad_expiry: 'Choose how long the link should work.',
  too_many_links: 'You have 20 links open. Revoke one you no longer need, then make a new one.',
};

// Print and QR open the public page's own print and QR views in a new tab (E87). Plain links, so a blocked window cannot lose them.
const views = (id, cls) => [
  h('a', { class: cls, href: printPath(id), target: '_blank', rel: 'noopener', 'aria-label': 'Print view of this link, opens in a new tab' }, 'Print'),
  h('a', { class: cls, href: qrPath(id), target: '_blank', rel: 'noopener', 'aria-label': 'QR code for this link, opens in a new tab' }, 'QR code'),
];

async function copy(text, input) {
  try { await navigator.clipboard.writeText(text); return toast('Link copied'); } catch { /* an older browser: select it instead */ }
  const box = typeof input === 'function' ? input() : input;
  box.focus(); box.select();
  let ok = false;
  try { ok = document.execCommand('copy'); } catch { /* nothing more to try */ }
  toast(ok ? 'Link copied' : 'Press and hold the link to copy it');
}

export default function share({ query }) {
  const want = query.get('badge');
  const head = h('h1', null, 'Share your passport');
  const sheet = h('section', { class: 'sheet' }, head, loading());
  const el = h('div', null, band({ slim: true }), sheet);
  let dead = false;
  let names = {};
  let skills = [];
  let links = [];
  let made = null;

  function ready(link) {
    const url = absoluteUrl(link.url, location.origin);
    const input = h('input', { id: 'the-link', value: url, readonly: true, 'aria-label': 'Your link' });
    return h('div', { class: 'fact', role: 'status' },
      h('b', null, 'Your link is ready'),
      h('div', { class: 'linkbox' }, input,
        h('div', { class: 'actions' },
          h('a', { class: 'btn sun', href: whatsappUrl(shareText(url)), target: '_blank', rel: 'noopener' }, 'WhatsApp'),
          h('button', { class: 'btn ghost', type: 'button', onclick: () => copy(url, input) }, 'Copy link'),
          views(link.id, 'btn ghost'))),
      h('p', { class: 'muted' }, 'Anyone who has this link can see the badges you chose until it ends. You can take it back below, any time.'));
  }

  // A link made earlier can be sent again, not only a new one. The box appears only if the phone cannot copy by itself.
  function copyOld(id, row) {
    const url = absoluteUrl('/p/' + id, location.origin);
    copy(url, () => row.querySelector('input') || row.appendChild(h('input', { value: url, readonly: true, 'aria-label': 'Your link' })));
  }

  async function revoke(l, btn) {
    btn.disabled = true;
    const r = await api('/api/v1/shares/' + encodeURIComponent(l.id), { method: 'DELETE' });
    if (dead) return;
    if (!r.ok) { btn.disabled = false; return toast(r.status === 0 ? 'You are offline. Try again when you are back online.' : 'That did not work. Try again.'); }
    if (made?.id === l.id) made = null;
    toast('Link revoked');
    await reload();
  }

  function paint() {
    const usable = skills.filter((s) => sharable(s.badge));
    const parts = [head];
    if (!usable.length) {
      parts.push(stateBox('empty', 'Nothing to share yet', 'Only badges that are current can be shared. Pass an exam and it will be here.', h('a', { class: 'btn', href: '/exams' }, 'Go to exams')));
    } else {
      const boxes = usable.map((s) => h('input', { type: 'checkbox', id: 'b-' + s.badge.id, value: s.badge.id, checked: want ? s.badge.id === want : true }));
      const sel = h('select', { id: 'days' }, EXPIRY_CHOICES.map((c) => h('option', { value: String(c.days), selected: c.days === DEFAULT_EXPIRY_DAYS }, c.label)));
      const msg = h('p', { class: 'err', role: 'alert' });
      const go = h('button', { class: 'btn sun', type: 'button', onclick: async () => {
        const ids = boxes.filter((b) => b.checked).map((b) => b.value);
        if (!ids.length) { msg.textContent = ERR.no_badges; return; }
        go.disabled = true; msg.textContent = '';
        const r = await api('/api/v1/shares', { method: 'POST', body: { badgeIds: ids, expiresInDays: Number(sel.value) } });
        if (dead) return;
        go.disabled = false;
        if (!r.ok) { msg.textContent = r.status === 0 ? 'You are offline. Connect and try again.' : ERR[r.data?.error?.code] ?? 'That did not work. Try again.'; return; }
        made = r.data;
        await reload();
      } }, 'Create link');
      parts.push(
        h('h2', { class: 'sub' }, 'Choose badges'),
        usable.map((s, i) => h('label', { class: 'check-row', for: boxes[i].id }, boxes[i], h('span', null, names[s.skillId] ?? s.skillId))),
        h('div', { class: 'field' }, h('label', { for: 'days' }, 'How long should the link work?'), sel),
        msg, h('div', { class: 'actions' }, go),
        made ? ready(made) : null);
    }
    const open = links.filter((l) => l.status === 'active');
    const past = links.filter((l) => l.status !== 'active');
    const row = (l) => h('div', { class: 'link-row' },
      h('div', { class: 'grow' }, h('b', null, `${l.badgeIds.length} ${l.badgeIds.length === 1 ? 'badge' : 'badges'}`), h('span', { class: 'sub-line' }, linkLine(l, Date.now()))),
      l.status === 'active' ? h('div', { class: 'row-actions' },
        h('button', { class: 'btn small ghost', type: 'button', 'aria-label': 'Copy link from your list', onclick: (e) => copyOld(l.id, e.currentTarget.closest('.link-row')) }, 'Copy link'),
        views(l.id, 'btn small ghost'),
        h('button', { class: 'btn small ghost', type: 'button', 'aria-label': 'Revoke this link', onclick: (e) => revoke(l, e.currentTarget) }, 'Revoke')) : null);
    parts.push(h('h2', { class: 'sub' }, 'Your links'),
      open.length ? open.map(row) : h('p', { class: 'muted' }, 'No link is open right now.'),
      past.length ? h('details', { class: 'xt' }, h('summary', null, `Ended links (${past.length})`), past.map(row)) : null);
    sheet.replaceChildren(...parts.flat().filter(Boolean)); // replaceChildren does not flatten lists or skip nulls
  }

  async function reload() {
    const r = await api('/api/v1/shares');
    if (dead) return;
    if (r.ok) links = r.data.items;
    paint();
  }

  async function load() {
    const [p, l, cat] = await Promise.all([api('/api/v1/passport'), api('/api/v1/shares'), loadCatalog().catch(() => ({}))]);
    if (dead) return;
    if (p.status === 0 || l.status === 0) return sheet.replaceChildren(head, offlineBox('Sharing needs an internet connection.'));
    if (p.status === 401) return sheet.replaceChildren(head, stateBox('empty', 'Sign in to share', 'Your badges belong to your account.', h('a', { class: 'btn', href: '/signin?next=/passport/share' }, 'Sign in')));
    if (!p.ok || !l.ok) return sheet.replaceChildren(head, errorBox('Sharing did not load.'));
    names = Object.fromEntries((cat.catalog?.skills ?? []).map((s) => [s.id, s.name]));
    skills = p.data.skills; links = l.data.items;
    paint();
  }
  load();
  return { el, title: 'Share', destroy: () => { dead = true; } };
}
