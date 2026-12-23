import { h } from '../core/dom.js';
import { api } from '../core/api.js';
import { band } from '../ui/band.js';
import { BADGE_TAG, loading, offlineBox, stateTag } from '../ui/kit.js';
import { dateOf, identityLabel } from '../shared/badges.js';

// The app's own words for a state (the same as on the passport and the shortlist); the server's for any it has no look for.
const tagFor = (b) => BADGE_TAG[b.status] ? stateTag(BADGE_TAG[b.status]) : h('span', { class: 'tag mute' }, b.word);

export default function hirePeopleProfile({ params }) {
  const sheet = h('section', { class: 'sheet' }, loading());
  const el = h('div', null, band({ slim: true }), sheet);
  let dead = false;

  const back = h('a', { class: 'btn ghost', href: '/hire/people' }, 'Back to search');
  const links = () => h('div', { class: 'actions' }, back, h('a', { class: 'btn ghost', href: '/hire/shortlist' }, 'Shortlist'));

  function failure(r) {
    const code = r.data?.error?.code;
    if (r.status === 0) return sheet.replaceChildren(h('h1', null, 'Person'), offlineBox('Profiles are not kept on this phone.', 'Connect to the internet to see this one.'), links());
    if (code === 'not_found' || r.status === 404) return sheet.replaceChildren(
      h('h1', null, 'Person not found'),
      h('p', { class: 'muted' }, 'We could not find that person. They may have stopped sharing, or the link may be old.'),
      links());
    const msg = r.data?.error?.message || 'That did not work. Try again.';
    sheet.replaceChildren(h('h1', null, 'Person'), h('p', { class: 'err', role: 'alert' }, msg),
      ...(code === 'view_limit' || code === 'employer_not_approved' || r.status === 403 || r.status === 429
        ? [h('a', { class: 'btn ghost', href: '/hire' }, 'Recruiter workspace')] : []),
      links());
  }

  async function load() {
    const r = await api('/api/v1/candidates/' + encodeURIComponent(params.handle));
    if (dead) return;
    if (!r.ok) return failure(r);
    const { candidate, shortlisted, invited } = r.data;
    let saved = !!shortlisted;
    const button = h('button', { class: 'btn ghost', type: 'button' }, saved ? 'Remove from shortlist' : 'Add to shortlist');
    const err = h('p', { class: 'err', role: 'alert' });
    const savedStatus = h('p', { class: 'muted', role: 'status', 'aria-live': 'polite' });
    button.addEventListener('click', async () => {
      button.disabled = true; err.textContent = '';
      const next = !saved;
      const result = await api('/api/v1/shortlist/' + encodeURIComponent(candidate.handle), { method: next ? 'PUT' : 'DELETE' });
      if (dead) return;
      button.disabled = false;
      if (!result.ok) { err.textContent = result.status === 0 ? 'You seem to be offline. Connect and try again.' : result.data?.error?.message || 'That did not work. Try again.'; return; }
      saved = next;
      button.textContent = saved ? 'Remove from shortlist' : 'Add to shortlist';
      savedStatus.textContent = saved ? 'Added to shortlist.' : 'Removed from shortlist.';
    });

    const badges = candidate.badges.length ? candidate.badges.map((b) => h('div', { class: 'row' },
      h('div', { class: 'grow' },
        h('div', { class: 'name' }, b.skill),
        h('div', { class: 'muted' }, b.how),
        h('div', { class: 'muted' }, b.status === 'valid' ? 'Valid until ' + dateOf(b.expiresAt)
          : b.status === 'expiring' ? 'Ends ' + dateOf(b.expiresAt)
            : b.status === 'expired' ? 'Ended ' + dateOf(b.expiresAt) : '')),
      tagFor(b)))
      : [h('p', { class: 'muted' }, 'They are not showing any badges right now.')];

    const invitation = invited
      ? h('p', { class: 'muted' }, 'You have invited this person. Wait for their answer.')
      : (() => {
        const open = h('button', { class: 'btn sun', type: 'button' }, 'Invite this person');
        open.addEventListener('click', () => {
          const role = h('input', { type: 'text', maxlength: '100', required: true });
          const message = h('textarea', { maxlength: '500' });
          const replyTo = h('input', { type: 'text', maxlength: '200', required: true, autocomplete: 'off', autocapitalize: 'off', spellcheck: 'false' });
          const alert = h('p', { class: 'err', role: 'alert' });
          const send = h('button', { class: 'btn sun', type: 'submit' }, 'Send invitation');
          const cancel = h('button', { class: 'btn ghost', type: 'button' }, 'Cancel');
          const form = h('form', null,
            h('label', { class: 'field' }, 'Role you are offering', role),
            h('label', { class: 'field' }, 'A short message (optional)', message),
            h('label', { class: 'field' }, 'Where they can reply: an email address, or a web address starting with https://', replyTo),
            h('p', { class: 'muted' }, 'Skillink emails them your role, message and reply address. They can say no or block your company, and a no is final.'),
            alert, h('div', { class: 'actions' }, send, cancel));
          cancel.addEventListener('click', () => { form.replaceWith(open); open.focus(); });
          form.addEventListener('submit', async (event) => {
            event.preventDefault();
            send.disabled = cancel.disabled = true; alert.textContent = ''; // no Cancel once it is on its way: it may well arrive
            const body = { roleTitle: role.value, replyTo: replyTo.value };
            if (message.value.trim()) body.message = message.value.trim();
            const result = await api('/api/v1/candidates/' + encodeURIComponent(candidate.handle) + '/invite', { method: 'POST', body });
            if (dead) return;
            if (!result.ok) {
              alert.textContent = result.status === 0 ? 'You seem to be offline. Connect and try again.' : result.data?.error?.message || 'That did not work. Try again.';
              send.disabled = cancel.disabled = false;
              return;
            }
            const sent = h('p', { class: 'muted', role: 'status', tabindex: '-1' }, 'Invitation sent. They can answer you at the address you gave, or say no in Skillink.');
            form.replaceWith(sent);
            sent.focus();
          });
          open.replaceWith(form);
          role.focus();
        });
        return open;
      })();

    sheet.replaceChildren(
      h('h1', null, candidate.name || 'Name not given'),
      h('p', { class: 'muted' }, identityLabel(candidate.identityLevel)),
      h('div', { class: 'rows' }, ...badges),
      invitation,
      h('p', { class: 'muted' }, 'The person can see that your company looked, by its name and the date. They never see your name or email.'),
      err, savedStatus, h('div', { class: 'actions' }, button), links());
  }

  load();
  return { el, title: 'Person', destroy: () => { dead = true; } };
}
