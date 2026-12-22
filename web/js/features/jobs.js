import { h } from '../core/dom.js';
import { api } from '../core/api.js';
import { store } from '../core/state.js';
import { loadCatalog } from '../core/catalog.js';
import { refreshPassport } from '../core/badges.js';
import { getPassport } from '../core/progress.js';
import { badgeMap } from '../shared/badges.js';
import { buildIndex } from '../shared/graph.js';
import { jobMatch, statesFor } from '../shared/assess.js';
import { band } from '../ui/band.js';
import { loading, stateBox } from '../ui/kit.js';

const shell = (...kids) => h('div', null, band({ slim: true }), h('section', { class: 'sheet' }, ...kids));
const error = (r) => r.status === 0 ? 'You are offline. Connect to see open jobs.' : 'Jobs could not be loaded. Try again.';
const safeApply = (value) => { try { const u = new URL(value); return u.protocol === 'https:' ? u.href : null; } catch { return null; } };

export async function context(withBadges = true) {
  const { catalog } = await loadCatalog();
  if (!catalog) return null;
  const index = buildIndex(catalog.skills);
  const signed = withBadges && store.get().user?.role === 'candidate';
  // Asked fresh, with the kept copy for offline. With neither, no count is shown: "0 of 6" would be a guess.
  const passport = signed ? await refreshPassport() || await getPassport() : null;
  const evidence = Object.fromEntries(Object.entries(badgeMap(passport)).map(([id, badge]) => [id, { badge }]));
  return { catalog, index, signed, known: Boolean(passport), states: statesFor(catalog.skills.map((s) => s.id), evidence, Date.now()) };
}
const match = (job, c) => c.known ? jobMatch(c.index, { required: job.requiredSkillIds }, c.states) : null;
const noCount = (c) => c.signed ? 'Your badges could not be checked. Connect to see your match.' : 'Sign in to see your skill match';
const postedBy = (job) => job.postedBy === 'employer' ? 'Posted by the employer. Skillink checked the employer, not this job.' : 'Added by Skillink.';
export const careersFor = (job, c) => c.catalog.careers.filter((career) => career.required.some((id) => job.requiredSkillIds.includes(id)));

const known = (c) => (j) => j.requiredSkillIds.every((id) => c.index.byId.has(id));
const page = (cursor) => api('/api/v1/jobs?limit=50' + (cursor ? '&cursor=' + encodeURIComponent(cursor) : ''));
// Every open listing this phone's catalogue can read, or null when a page could not be fetched.
export async function openJobs(c) {
  const items = [];
  let cursor = null;
  do {
    const r = await page(cursor);
    if (!r.ok) return null;
    items.push(...r.data.items.filter(known(c)));
    cursor = r.data.next;
  } while (cursor);
  return items;
}

function row(job, c) {
  const m = match(job, c);
  const gap = m?.missing.length ? m.missing.map((id) => c.catalog.skills.find((s) => s.id === id)?.name ?? id).join(', ') : '';
  return h('a', { class: 'big-row', href: '/jobs/' + encodeURIComponent(job.id) },
    h('div', { class: 'grow' }, h('b', null, job.title), h('span', { class: 'sub-line' }, job.company + (job.postedBy === 'employer' ? ' · posted by the employer' : '')),
      h('span', { class: 'sub-line' }, m ? `You have ${m.count} of ${m.total}` : noCount(c)),
      gap ? h('span', { class: 'sub-line' }, 'Still needed: ' + gap) : null));
}

export default async function jobs() {
  const sheet = h('section', { class: 'sheet' }, h('h1', null, 'Opportunities'), loading());
  const el = h('div', null, band({ slim: true }), sheet);
  let dead = false, next = null, busy = false, items = [], selected = 'all', loadError = null;
  const c = await context();
  if (dead) return { el, title: 'Opportunities' };
  if (!c) { sheet.replaceChildren(h('h1', null, 'Opportunities'), stateBox('offline', 'Jobs need a connection', 'Connect to load the skills and open listings.')); return { el, title: 'Opportunities' }; }
  const invites = h('a', { class: 'crumbs', href: '/passport/invitations' }, 'Invitations');
  if (c.signed) api('/api/v1/me/invites').then((r) => {
    if (r.ok && r.data.items.length) invites.textContent = `Invitations (${r.data.items.length}${r.data.next ? '+' : ''})`;
  });
  const filter = h('select', { 'aria-label': 'Filter by career' });
  const paint = () => {
    const shown = selected === 'all' ? items : items.filter((j) => careersFor(j, c).some((x) => x.id === selected));
    sheet.replaceChildren(...[h('h1', null, 'Opportunities'),
      h('p', { class: 'muted' }, 'Skillink has not checked these offers. Never pay money to get a job.'),
      h('div', { class: 'actions' }, invites, h('a', { class: 'crumbs', href: '/insights/market' }, 'Market at a glance')),
      h('label', { class: 'field' }, 'Career', filter),
      !items.length && loadError ? stateBox(loadError.status === 0 ? 'offline' : 'error', loadError.status === 0 ? 'You are offline' : 'Jobs could not be loaded', error(loadError), h('button', { class: 'btn ghost', type: 'button', onclick: more }, 'Try again')) : shown.length ? h('div', { class: 'rows' }, shown.map((j) => row(j, c))) : h('p', { class: 'muted' }, selected === 'all' ? 'No open jobs yet. Check back soon.' : 'No open jobs match this career yet.'),
      loadError && items.length ? h('p', { class: 'err', role: 'alert' }, error(loadError)) : null].filter(Boolean));
    filter.replaceChildren(h('option', { value: 'all' }, 'All careers'), ...c.catalog.careers.filter((career) => items.some((j) => careersFor(j, c).some((x) => x.id === career.id))).map((career) => h('option', { value: career.id }, career.name)));
    filter.value = selected;
    if (next) sheet.append(h('button', { class: 'btn ghost', type: 'button', disabled: busy, onclick: more }, busy ? 'Loading…' : 'Show more'));
  };
  filter.addEventListener('change', () => { selected = filter.value; paint(); filter.focus(); });
  async function more() {
    if (busy || !next && items.length) return;
    busy = true; paint();
    const r = await page(next);
    busy = false;
    if (dead) return;
    if (!r.ok) { loadError = r; paint(); return; }
    loadError = null;
    const before = sheet.querySelectorAll('.big-row').length;
    // A listing for a skill this phone's catalogue does not have yet cannot be matched, so it waits for the next catalogue.
    items.push(...r.data.items.filter(known(c))); next = r.data.next; paint();
    if (before) sheet.querySelectorAll('.big-row')[before]?.focus();
  }
  more();
  return { el, title: 'Opportunities', destroy: () => { dead = true; } };
}

export async function detail({ params }) {
  const c = await context();
  const sheet = h('section', { class: 'sheet' }, h('h1', null, 'Job details'), loading());
  const el = h('div', null, band({ slim: true }), sheet);
  if (!c) { sheet.replaceChildren(h('h1', null, 'Job details'), stateBox('offline', 'You are offline', 'Connect to load this listing.')); return { el, title: 'Job details' }; }
  let cursor = null, job = null, more = true;
  while (more && !job) {
    const r = await page(cursor);
    if (!r.ok) { sheet.replaceChildren(h('h1', null, 'Job details'), stateBox(r.status === 0 ? 'offline' : 'error', 'Could not load this listing', error(r), h('button', { class: 'btn', type: 'button', onclick: () => location.reload() }, 'Try again'))); return { el, title: 'Job details' }; }
    job = r.data.items.find((j) => j.id === params.id && known(c)(j)) || null;
    cursor = r.data.next; more = Boolean(cursor);
  }
  if (!job) { sheet.replaceChildren(h('h1', null, 'This listing is no longer available'), h('p', { class: 'muted' }, 'It may have ended or been removed.')); return { el, title: 'Listing unavailable' }; }
  const m = match(job, c), names = (ids) => ids.map((id) => c.catalog.skills.find((s) => s.id === id)?.name ?? id);
  const apply = safeApply(job.applyUrl);
  const report = c.signed ? h('button', { class: 'btn ghost', type: 'button' }, 'Report this listing')
    : h('a', { class: 'btn ghost', href: '/signin?next=' + encodeURIComponent('/jobs/' + job.id) }, 'Sign in to report this listing');
  const feedback = h('p', { role: 'status' });
  if (c.signed) report.addEventListener('click', async () => {
    report.disabled = true;
    const r = await api('/api/v1/reports', { method: 'POST', body: { kind: 'listing', targetId: job.id } });
    report.disabled = false;
    feedback.textContent = r.ok ? 'Thanks. A person will read your report.' : r.status === 0 ? 'You are offline. Connect and try again.' : r.data?.error?.message || 'That did not work. Try again.';
  });
  sheet.replaceChildren(...[h('a', { class: 'crumbs', href: '/jobs' }, 'All opportunities'),
    h('h1', null, job.title), h('p', { class: 'muted' }, job.company), h('p', { class: 'muted' }, postedBy(job)),
    h('p', { class: 'muted' }, 'Skillink has not checked this offer. Never pay money to get a job.'),
    h('h2', { class: 'sub' }, 'Skills this job needs'),
    m ? h('p', { class: 'fact' }, `You have ${m.count} of ${m.total} required skills.`) : h('p', { class: 'muted' }, noCount(c)),
    h('h3', { class: 'sub' }, 'Required skills'), h('ul', { class: 'plain' }, names(job.requiredSkillIds).map((n) => h('li', null, n))),
    m?.missing.length ? h('h3', { class: 'sub' }, 'Still needed') : null,
    m?.missing.length ? h('ul', { class: 'plain' }, names(m.missing).map((n) => h('li', null, n))) : null,
    h('div', { class: 'actions' }, apply ? h('a', { class: 'btn sun main-sun', href: apply, target: '_blank', rel: 'noopener noreferrer' }, 'Apply on employer site') : null, report),
    feedback].filter(Boolean));
  return { el, title: job.title };
}
