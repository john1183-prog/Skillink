import { h } from '../core/dom.js';
import { api } from '../core/api.js';
import { band } from '../ui/band.js';
import { store } from '../core/state.js';
import { loading, errorBox, offlineBox } from '../ui/kit.js';
import { toast } from '../ui/toast.js';

// The recruiter's home (chat 11): join, where the check stands, and editing. Checking a passport and searching come with the next screens.
const MAIL = 'mailto:skillink01@gmail.com';
const FIELDS = [
  ['name', 'Company or organisation name', { autocomplete: 'organization', maxlength: 120 }],
  ['website', 'Website (starts with https://)', { type: 'url', inputmode: 'url', autocomplete: 'url', maxlength: 200 }],
  ['hiringFor', 'What you hire for, for example data entry staff', { maxlength: 200 }],
  ['roleTitle', 'Your job title', { autocomplete: 'organization-title', maxlength: 100 }],
  ['cacNumber', 'CAC registration number (needed if your email is a free address like Gmail)', { maxlength: 20 }],
];
const FIXED = ['name', 'website', 'cacNumber']; // the identity is fixed once approved
const STATUS = {
  pending: ['We are checking your details', 'A person at Skillink is reading them. We will email you when we have decided. You can still change your details below.'],
  needs_info: ['We need a little more from you', 'Read our note, fix what it asks for and send your details again.'],
  not_approved: ['We could not approve this account', 'Our reason is below. If you think we got it wrong, email us.'],
  suspended: ['This account is suspended', 'Our reason is below. If you think it is a mistake, email us.'],
  approved: ['Your employer is approved', 'Browse people who have chosen to be found.'],
};

function form(e, done) {
  const inputs = {};
  const err = h('p', { class: 'err', role: 'alert' });
  const send = h('button', { class: 'btn sun', type: 'submit' }, !e ? 'Send for checking' : e.state === 'needs_info' ? 'Send again' : 'Save changes');
  const parts = FIELDS.map(([key, label, props]) => {
    if (e && e.state === 'approved' && FIXED.includes(key)) return e[key] ? h('p', { class: 'muted' }, `${label.split(' (')[0]}: ${e[key]} (fixed once approved)`) : null;
    inputs[key] = h('input', { ...props, value: e ? e[key] || '' : '', required: key !== 'cacNumber' });
    return h('label', { class: 'field' }, label, inputs[key]);
  });
  const el = h('form', null, ...parts, err, send);
  el.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const values = Object.fromEntries(Object.entries(inputs).map(([k, i]) => [k, i.value.trim()]));
    const body = e ? Object.fromEntries(Object.entries(values).filter(([k, v]) => v !== (e[k] || ''))) : values;
    if (!e && !body.cacNumber) delete body.cacNumber;
    if (e && !Object.keys(body).length) { err.textContent = 'Change something first, then save.'; return; }
    send.disabled = true; err.textContent = '';
    const r = await api('/api/v1/employer', { method: e ? 'PATCH' : 'POST', body });
    send.disabled = false;
    if (r.ok) { toast(e ? 'Saved.' : 'Sent. We will email you.'); return done(); }
    err.textContent = r.status === 0 ? 'You seem to be offline. Connect and try again.' : r.data && r.data.error ? r.data.error.message : 'That did not work. Try again.';
  });
  return el;
}

function view(e, reload) {
  if (!e) {
    const user = store.get().user;
    return h('div', null, h('h1', null, 'Tell us who you hire for'), h('p', { class: 'muted' }, `Signed in as ${user ? user.email : 'a recruiter'}.`),
      h('p', null, 'A person at Skillink reads this before your account is approved. We email you the answer.'), form(null, reload));
  }
  const [title, text] = STATUS[e.state];
  const slot = h('div');
  const show = () => slot.replaceChildren(form(e, reload));
  const shut = e.state === 'not_approved' || e.state === 'suspended';
  if (e.state === 'needs_info') show();
  const lines = [['Company', e.name], ['Website', e.website], ['Hiring for', e.hiringFor], ['Your job title', e.roleTitle], ['CAC number', e.cacNumber]]
    .filter(([, v]) => v).map(([k, v]) => h('p', null, h('span', { class: 'muted' }, `${k}: `), v));
  return h('div', null, h('h1', null, title), h('p', null, text),
    e.state === 'approved' ? h('p', { class: 'muted' }, 'Your saved people are in your ', h('a', { class: 'inline', href: '/hire/shortlist' }, 'Shortlist'), '.') : null,
    e.reason ? h('div', { class: e.state === 'needs_info' ? 'verdict ask' : 'verdict no' }, h('strong', null, 'Our note'), h('p', null, e.reason)) : null,
    ...(e.state === 'needs_info' ? [] : lines), // the open form already shows them
    h('div', { class: 'actions' },
      shut || e.state === 'needs_info' ? null : h('button', { class: 'btn ghost', type: 'button', onclick: show }, 'Change my details'),
      shut ? h('a', { class: 'btn ghost', href: MAIL }, 'Email us') : null,
      e.state === 'approved' ? h('a', { class: 'btn sun', href: '/hire/people' }, 'Find people') : null,
      e.state === 'approved' ? h('a', { class: 'btn ghost', href: '/hire/jobs' }, 'Your job listings') : null,
      h('a', { class: 'btn ghost', href: '/help' }, 'Help')),
    slot);
}

export default async function hire() {
  const sheet = h('section', { class: 'sheet' }, loading(2));
  const load = async () => {
    const r = await api('/api/v1/employer');
    if (r.ok) store.set({ employerState: r.data.employer ? r.data.employer.state : null });
    sheet.replaceChildren(r.status === 0 ? offlineBox('Your employer details are not kept on this phone.', 'Connect to the internet to see them.') : !r.ok ? errorBox('We could not load your employer page.') : view(r.data.employer, load));
  };
  load();
  return { el: h('div', null, band({ slim: true }), sheet), title: 'Recruiter workspace' };
}
