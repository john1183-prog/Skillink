import { h } from '../core/dom.js';
import { saveProfile } from '../core/auth.js';
import { kvGet } from '../core/db.js';
import { store } from '../core/state.js';
import { band } from '../ui/band.js';

const LEVELS = ['', '100L', '200L', '300L', '400L', '500L', 'Graduate', 'Other'];

// Saves as you type, so there is no Save button to forget. Guests save on the device;
// signed-in people save to the account as well.
export default async function profile() {
  let saved = {};
  try {
    saved = (await kvGet('profile')) || {};
  } catch {
    /* start empty */
  }
  const user = store.get().user;
  if (user && user.profile) saved = { ...saved, ...user.profile };

  const name = h('input', { id: 'name', name: 'name', autocomplete: 'name', maxlength: '100', value: saved.name || '' });
  const school = h('input', { id: 'school', name: 'institution', autocomplete: 'organization', maxlength: '100', value: saved.institution || '', placeholder: 'For example, FUTA' });
  const level = h('select', { id: 'level', name: 'level' },
    LEVELS.map((l) => h('option', { value: l, selected: (saved.level || '') === l }, l || 'Select your level')));
  const status = h('p', { class: 'muted', role: 'status' }, '');

  let timer = null;
  const send = async () => {
    timer = null;
    const where = (await saveProfile({ name: name.value.trim(), institution: school.value.trim(), level: level.value })).where;
    status.textContent = where === 'account' ? 'Saved to your account.' : 'Saved on this device.';
  };
  const save = () => {
    clearTimeout(timer);
    timer = setTimeout(send, 500);
  };
  for (const el of [name, school]) el.addEventListener('input', save);
  level.addEventListener('change', save);

  const el = h('div', null,
    band({ slim: true }),
    h('section', { class: 'sheet' },
      h('h1', null, 'Profile'),
      h('p', { class: 'muted' }, 'All optional. It saves as you type.'),
      h('label', { class: 'field', for: 'name' }, h('span', null, 'Name'), name),
      h('label', { class: 'field', for: 'school' }, h('span', null, 'School'), school),
      h('label', { class: 'field', for: 'level' }, h('span', null, 'Level'), level),
      status));
  // Leaving within half a second of typing still saves it.
  return { el, title: 'Profile', destroy: () => { if (timer) { clearTimeout(timer); send(); } } };
}
