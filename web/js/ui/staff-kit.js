import { h } from '../core/dom.js';
import { api } from '../core/api.js';
import { store } from '../core/state.js';
import { toast } from './toast.js';

// Shared by the staff screens (chat 10). A staff session ends after 12 hours or 30 idle minutes, so a 401 on any call means
// "sign in again", and the screen says so instead of showing an empty list.
// Forget the person first: the door sends anyone it believes is signed in straight back to the desk.
export function sessionEnded(navigate) {
  store.set({ user: null }); toast('Your staff session ended. Sign in again.'); navigate('/staff', { replace: true });
}
export async function staffApi(navigate, path, opts) {
  const r = await api(path, opts);
  if (r.status === 401) sessionEnded(navigate);
  return r;
}
export const say = (r, fallback = 'Something went wrong. Try again.') => (r.status === 0 ? 'No connection. Try again.' : (r.data && r.data.error && r.data.error.message) || fallback);
export const err = (text) => h('p', { class: 'err', role: 'alert' }, text);
export const DAY = 86_400_000;
export const ago = (t, now) => { const d = Math.floor((now - t) / DAY); return d < 1 ? 'today' : d === 1 ? 'yesterday' : `${d} days ago`; };
export const clock = (i) => (i.late ? `Late by ${-i.daysLeft} day${i.daysLeft === -1 ? '' : 's'}` : `${i.daysLeft} day${i.daysLeft === 1 ? '' : 's'} left`);
export const SIGNALS = { impossible_pace: 'Answered faster than anyone can read', clock_mismatch: 'The device clock and ours disagree' };

// One decision: pick a choice, write the reason, save. `needReason(choice)` says whether the reason box must be filled.
// `save(choice, reason)` resolves { ok, text } and the form shows the text; `done()` runs after a save that worked.
export function decisionForm({ id, choices, labels, needReason = () => true, hint, save, done }) {
  let pick = null;
  const msg = h('p', { role: 'status', class: 'muted' });
  const text = h('textarea', { rows: 3, maxlength: 1000, 'aria-label': 'Reason' });
  const go = h('button', { class: 'btn main', type: 'button', disabled: true }, 'Save the decision');
  const sync = () => { go.disabled = !pick || (needReason(pick) && text.value.trim().length < 3); };
  const radios = choices.map((c) => h('label', { class: 'pick' }, h('input', { type: 'radio', name: `d-${id}`, value: c, onchange: () => { pick = c; sync(); } }), ' ', labels[c] || c));
  text.addEventListener('input', sync);
  go.addEventListener('click', async () => {
    go.disabled = true;
    msg.textContent = 'Saving…';
    const r = await save(pick, text.value.trim());
    msg.textContent = r.text || '';
    if (r.ok) done(r); else sync();
  });
  return h('div', { class: 'decide' }, h('div', { class: 'picks', role: 'radiogroup', 'aria-label': 'Decision' }, radios), h('label', { class: 'field' }, hint || 'Reason', text), h('div', { class: 'actions' }, go), msg);
}
