import { h } from '../core/dom.js';
import { api } from '../core/api.js';
import { loadCatalog } from '../core/catalog.js';
import { band } from '../ui/band.js';
import { loading, stateBox } from '../ui/kit.js';
import { toast } from '../ui/toast.js';

// An approved employer's own listings (E133): post, change and end. The company name comes from the account.
const day = (t) => new Date(t).toISOString().slice(0, 10); // for date inputs
const shown = (t) => new Date(t).toLocaleDateString(undefined, { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
const say = (r) => r.status === 0 ? 'You seem to be offline. Connect and try again.' : r.data?.error?.message || 'That did not work. Try again.';
const BASE = '/api/v1/employer/jobs';

export default async function hireJobs({ navigate }) {
  const sheet = h('section', { class: 'sheet' }, loading());
  const el = h('div', null, band({ slim: true }), sheet);
  let skills = [];
  let company = '';

  // One form for a new listing and for changing one; a change sends only what is different.
  function form(job, done) {
    const field = (label, props) => { const input = h('input', { ...props, required: true }); return { input, el: h('label', { class: 'field' }, label, input) }; };
    const title = field('Job title', { maxlength: 120, value: job?.title ?? '' });
    const url = field('Where to apply (starts with https://)', { type: 'url', maxlength: 500, value: job?.applyUrl ?? '' });
    const ends = field('Last day it shows (up to 180 days from today)', { type: 'date', value: job ? day(job.expiresAt) : '' });
    const boxes = skills.map((s) => h('input', { type: 'checkbox', value: s.id, checked: job?.requiredSkillIds.includes(s.id) }));
    const err = h('p', { class: 'err', role: 'alert' });
    const save = h('button', { class: 'btn sun', type: 'submit' }, job ? 'Save changes' : 'Post the job');
    const f = h('form', null, title.el, url.el, ends.el,
      h('fieldset', { class: 'skills' }, h('legend', null, 'Skills it needs (1 to 10)'), skills.map((s, i) => h('label', { class: 'check-row' }, boxes[i], h('span', null, s.name)))),
      err, h('div', { class: 'actions' }, save));
    f.addEventListener('submit', async (ev) => {
      ev.preventDefault();
      const now = { title: title.input.value.trim(), applyUrl: url.input.value.trim(), expiresAt: ends.input.value, requiredSkillIds: boxes.filter((b) => b.checked).map((b) => b.value) };
      const was = job && { ...job, expiresAt: day(job.expiresAt) };
      const body = job ? Object.fromEntries(Object.entries(now).filter(([k, v]) => String(v) !== String(was[k]))) : now;
      if (!now.requiredSkillIds.length) { err.textContent = 'Choose at least one skill.'; return; }
      if (!Object.keys(body).length) { err.textContent = 'Change something first, then save.'; return; }
      save.disabled = true; err.textContent = '';
      const r = await api(job ? `${BASE}/${job.id}` : BASE, { method: job ? 'PATCH' : 'POST', body });
      save.disabled = false;
      if (!r.ok) { err.textContent = say(r); return; }
      toast(job ? 'Saved.' : 'Posted.');
      done();
    });
    return f;
  }

  function card(job) {
    const slot = h('div');
    const actions = h('div', { class: 'actions' });
    const button = (label, onclick) => h('button', { class: 'btn ghost', type: 'button', onclick }, label);
    const idle = () => actions.replaceChildren(
      button('Edit', () => slot.replaceChildren(...slot.firstChild ? [] : [form(job, load)])),
      button('End listing', () => {
        const yes = button('Yes, end it', async () => {
          yes.disabled = true;
          const r = await api(`${BASE}/${job.id}/expire`, { method: 'POST' });
          if (!r.ok) { yes.disabled = false; toast(say(r)); return; }
          toast('Listing ended.');
          load();
        });
        actions.replaceChildren(yes, button('Keep it', idle));
        yes.focus();
      }));
    if (job.live) idle();
    const names = job.requiredSkillIds.map((id) => skills.find((s) => s.id === id)?.name ?? id).join(', ');
    return h('article', { class: 'invite' }, h('h3', { class: 'sub' }, job.title),
      h('p', { class: 'muted' }, `${job.live ? 'Shows until' : 'Ended'} ${shown(job.expiresAt)}. Skills: ${names}.`),
      h('p', { class: 'muted' }, job.applyUrl), job.live ? actions : null, slot);
  }

  async function load() {
    const [mine, me, cat] = await Promise.all([api(BASE), api('/api/v1/employer'), loadCatalog()]);
    if (mine.status === 403) return navigate('/hire', { replace: true });
    if (!mine.ok || !me.ok || !cat.catalog) return sheet.replaceChildren(stateBox('offline', 'Could not load your listings', say(mine.ok ? me : mine), h('button', { class: 'btn', type: 'button', onclick: load }, 'Try again')));
    skills = cat.catalog.skills;
    company = me.data.employer.name;
    sheet.replaceChildren(h('a', { class: 'crumbs', href: '/hire' }, 'Recruiter home'), h('h1', null, 'Your job listings'),
      h('p', { class: 'muted' }, `Posted as ${company}. Students see it at once. Never ask applicants to pay.`),
      h('h2', { class: 'sub' }, 'Post a job'), form(null, load),
      h('h2', { class: 'sub' }, 'Listings'),
      ...(mine.data.items.length ? mine.data.items.map(card) : [h('p', { class: 'muted' }, 'You have not posted a job yet.')]));
  }
  load();
  return { el, title: 'Your job listings' };
}
