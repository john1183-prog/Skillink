import { h } from '../core/dom.js';
import { api } from '../core/api.js';
import { band } from '../ui/band.js';
import { staffNav } from '../ui/staff-nav.js';
import { toast } from '../ui/toast.js';
import { err, say, staffApi } from '../ui/staff-kit.js';

const day = (t) => new Date(t).toISOString().slice(0, 10); // for date inputs
const shown = (t) => new Date(t).toLocaleDateString(undefined, { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });

// Opportunities, entered by hand: title, company, where to apply (https only), the skills it asks for, and the last day it shows.
export default async function staffJobs({ navigate }) {
  const f = (label, props) => { const input = h(props.tag || 'input', { ...props, tag: null }); return [h('label', { class: 'field' }, label, input), input]; };
  const [t1, title] = f('Title', { maxlength: 120, required: true });
  const [t2, company] = f('Company', { maxlength: 80, required: true });
  const [t3, url] = f('Where to apply (starts with https://)', { type: 'url', maxlength: 500, required: true });
  const [t4, ends] = f('Last day it shows (up to 180 days from today)', { type: 'date', required: true });
  const skills = h('fieldset', { class: 'skills' }, h('legend', null, 'Skills it asks for (1 to 10)'), h('p', { class: 'muted' }, 'Loading skills…'));
  const msg = h('p', { role: 'status' });
  const save = h('button', { class: 'btn main', type: 'button' }, 'Add the listing');
  const list = h('div', null);
  const form = h('div', { class: 'staff-item' }, h('h2', null, 'Add a listing'), t1, t2, t3, t4, skills, h('div', { class: 'actions' }, save), msg);
  const sheet = h('section', { class: 'sheet staff' }, h('h1', null, 'Jobs'), staffNav('/staff/jobs'), form, h('h2', null, 'Listings'), list);

  api('/api/v1/content/catalog').then((r) => skills.replaceChildren(h('legend', null, 'Skills it asks for (1 to 10)'), ...(r.ok ? r.data.skills.map((s) => h('label', { class: 'pick' }, h('input', { type: 'checkbox', value: s.id }), ' ', s.name)) : [err('Could not load the skills.')])));
  save.addEventListener('click', async () => {
    const ids = [...skills.querySelectorAll('input:checked')].map((i) => i.value);
    save.disabled = true; msg.className = 'muted'; msg.textContent = 'Saving…';
    const r = await staffApi(navigate, '/api/v1/staff/jobs', { method: 'POST', body: { title: title.value, company: company.value, applyUrl: url.value, requiredSkillIds: ids, expiresAt: ends.value } });
    save.disabled = false;
    msg.className = r.ok ? 'good-line' : 'err';
    msg.textContent = r.ok ? 'Added.' : say(r);
    if (r.ok) { [title, company, url, ends].forEach((i) => { i.value = ''; }); skills.querySelectorAll('input').forEach((i) => { i.checked = false; }); load(); }
  });
  async function load() {
    const r = await staffApi(navigate, '/api/v1/staff/jobs');
    if (!r.ok) return list.replaceChildren(err(r.status === 403 ? 'Only an administrator can enter jobs.' : say(r)));
    list.replaceChildren(...(r.data.items.length ? r.data.items.map((j) => {
      const card = h('article', { class: 'staff-item' });
      const end = h('button', { class: 'btn ghost', type: 'button' }, 'End it now');
      const lastDay = h('button', { class: 'btn ghost', type: 'button' }, 'Change the last day');
      const details = h('button', { class: 'btn ghost', type: 'button' }, 'Edit details');
      const actions = h('div', { class: 'actions' }, lastDay, details, end);
      const formSlot = h('div', null);
      let openForm = null;
      const setSaving = (saving) => { lastDay.disabled = saving; details.disabled = saving; end.disabled = saving; };
      const showForm = (type) => {
        if (openForm === type) { openForm = null; formSlot.replaceChildren(); return; }
        openForm = type;
        const feedback = h('p', { class: 'muted', role: 'alert' });
        const fields = [];
        let payload;
        let validate = () => true;
        if (type === 'date') {
          const input = h('input', { type: 'date', value: day(j.expiresAt), required: true });
          fields.push(h('label', { class: 'field' }, 'New last day (up to 180 days from today)', input));
          validate = () => input.reportValidity();
          payload = () => input.value === day(j.expiresAt) ? null : { expiresAt: input.value };
        } else {
          const titleInput = h('input', { type: 'text', value: j.title, maxlength: 120, required: true });
          const companyInput = h('input', { type: 'text', value: j.company, maxlength: 80, required: true });
          const urlInput = h('input', { type: 'url', value: j.applyUrl, maxlength: 500, required: true });
          fields.push(h('label', { class: 'field' }, 'Title', titleInput), h('label', { class: 'field' }, 'Company', companyInput), h('label', { class: 'field' }, 'Where to apply (starts with https://)', urlInput));
          validate = () => [titleInput, companyInput, urlInput].every((input) => input.reportValidity());
          payload = () => {
            const body = {};
            if (titleInput.value.trim() !== j.title) body.title = titleInput.value;
            if (companyInput.value.trim() !== j.company) body.company = companyInput.value;
            if (urlInput.value.trim() !== j.applyUrl) body.applyUrl = urlInput.value;
            return Object.keys(body).length ? body : null;
          };
        }
        const saveEdit = h('button', { class: 'btn ghost', type: 'button' }, 'Save');
        saveEdit.addEventListener('click', async () => {
          if (!validate()) return;
          const body = payload();
          if (!body) { feedback.className = 'muted'; feedback.textContent = 'Nothing changed.'; return; }
          setSaving(true); saveEdit.disabled = true; feedback.className = 'muted'; feedback.textContent = 'Saving…';
          const result = await staffApi(navigate, `/api/v1/staff/jobs/${j.id}`, { method: 'PATCH', body });
          if (result.ok) { toast('Saved.'); load(); }
          else { setSaving(false); saveEdit.disabled = false; feedback.className = 'err'; feedback.textContent = say(result); }
        });
        formSlot.replaceChildren(...fields, h('div', { class: 'actions' }, saveEdit), feedback);
      };
      lastDay.addEventListener('click', () => showForm('date'));
      details.addEventListener('click', () => showForm('details'));
      let sure = false; // it cannot be undone
      end.addEventListener('click', async () => {
        if (!sure) { sure = true; end.textContent = 'Tap again to end it'; return; }
        setSaving(true); const x = await staffApi(navigate, `/api/v1/staff/jobs/${j.id}/expire`, { method: 'POST' }); if (x.ok) { toast('Listing ended.'); load(); } else { setSaving(false); toast(say(x)); } });
      card.append(h('p', null, h('strong', null, j.title), ` · ${j.company}`), h('p', { class: 'muted' }, j.live ? `Shows until ${shown(j.expiresAt)}.` : `Ended ${shown(j.expiresAt)}.`, ` Skills: ${j.requiredSkillIds.join(', ')}.`), h('p', { class: 'muted' }, j.applyUrl), ...(j.live ? [actions] : []), formSlot);
      return card;
    }) : [h('p', { class: 'muted' }, 'No listings yet.')]));
  }
  load();
  return { el: h('div', null, band({ slim: true }), sheet), title: 'Jobs', chrome: false };
}
