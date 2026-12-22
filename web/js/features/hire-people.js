import { h } from '../core/dom.js';
import { api } from '../core/api.js';
import { loadCatalog } from '../core/catalog.js';
import { band } from '../ui/band.js';
import { loading } from '../ui/kit.js';
import { store } from '../core/state.js';

// The last search, kept while the app is open, so that coming back from a profile does not lose it. Tied to the account.
let kept = null;

export default async function hirePeople() {
  const sheet = h('section', { class: 'sheet' }, loading(3));
  const root = h('div', null, band({ slim: true }), sheet);
  let catalog;
  try {
    const loaded = await loadCatalog();
    catalog = loaded.catalog;
  } catch {
    catalog = null;
  }
  if (!catalog) {
    sheet.replaceChildren(h('h1', null, 'Find people'), h('p', { class: 'muted' }, 'The career and skill list is not available. Connect to the internet and try again.'));
    return { el: root, title: 'Find people' };
  }

  const skillNames = new Map(catalog.skills.map((skill) => [skill.id, skill.name]));
  const career = h('select', { name: 'career' },
    h('option', { value: '' }, 'Any career'),
    ...[...catalog.careers].sort((a, b) => a.name.localeCompare(b.name)).map((item) => h('option', { value: item.id }, item.name)));
  const identity = h('select', { name: 'minIdentity' },
    h('option', { value: '' }, 'Any email'),
    h('option', { value: 'school_email' }, 'School email only'));
  const skillChecks = catalog.skills.map((skill) => {
    const input = h('input', { type: 'checkbox', value: skill.id });
    const label = h('label', { class: 'pick' }, input, h('span', null, skill.name));
    return { id: skill.id, input, label };
  });
  const skillSet = h('div', { class: 'picks' }, skillChecks.map((item) => item.label));
  const skillsSummary = h('summary', null, 'Choose skills');
  const skillsDetails = h('details', { class: 'help-box' },
    skillsSummary,
    h('p', { class: 'muted' }, 'They must have all of these. Choose up to 10.'),
    skillSet);
  const formError = h('p', { class: 'err', role: 'alert' });
  const listError = h('p', { class: 'err', role: 'alert' }); // a failed search or Show more is told where the person is looking, under the list
  const searchButton = h('button', { class: 'btn sun', type: 'submit' }, 'Search');
  const form = h('form', null,
    h('label', { class: 'field' }, 'Career', career),
    skillsDetails,
    h('label', { class: 'field' }, 'Email', identity),
    formError,
    searchButton);
  const results = h('div', { class: 'rows' });
  const resultStatus = h('p', { class: 'muted', role: 'status', 'aria-live': 'polite' });
  const moreWrap = h('div', { class: 'actions' });
  let cursor = null;
  let activeFilters = { career: '', skills: [], identity: '' };
  let requestId = 0;
  let busy = false;

  const selectedSkills = () => skillChecks.filter((item) => item.input.checked).map((item) => item.id);
  const setError = (text) => { formError.textContent = text; };
  const setListError = (text) => { listError.textContent = text; };

  const countSkills = () => {
    const n = selectedSkills().length;
    skillsSummary.textContent = n ? `Skills chosen: ${n}` : 'Choose skills';
  };
  const restore = (f) => {
    career.value = f.career;
    identity.value = f.identity;
    skillChecks.forEach((item) => { item.input.checked = f.skills.includes(item.id); });
    countSkills();
  };

  skillChecks.forEach((item) => item.input.addEventListener('change', () => {
    const chosen = selectedSkills();
    if (chosen.length > 10) {
      item.input.checked = false;
      setError('Choose up to 10 skills.');
    } else {
      setError('');
    }
    countSkills();
  }));

  const rowFor = (person) => {
    const selectedCareer = catalog.careers.find((item) => item.id === activeFilters.career);
    const badges = person.shownBadges.map((badge) => h('span', {
      class: 'tag ' + (badge.status === 'valid' ? 'good' : 'warn'),
    }, skillNames.get(badge.skillId) || 'Skill', ' · ', badge.status === 'valid' ? 'Verified' : 'Expiring soon'));
    return h('a', { class: 'row', href: '/hire/people/' + encodeURIComponent(person.handle) },
      h('div', { class: 'grow' },
        h('div', { class: 'name' }, person.name || 'Name not given'),
        selectedCareer ? h('div', { class: 'muted' }, `Has ${person.matched} of the ${selectedCareer.required.length} skills this career needs`) : null,
        h('div', { class: 'pill-row' }, badges)));
  };

  const showMore = async () => {
    if (!cursor || busy) return;
    await search(true);
  };

  async function search(append = false) {
    if (busy) return;
    busy = true;
    const id = ++requestId;
    searchButton.disabled = true;
    moreButton.disabled = true;
    setError('');
    setListError('');
    if (!append) {
      activeFilters = { career: career.value, skills: selectedSkills(), identity: identity.value };
      kept = { user: store.get().user?.id, ...activeFilters };
      cursor = null;
      results.replaceChildren();
      moreWrap.replaceChildren();
      resultStatus.textContent = '';
    }
    const params = new URLSearchParams();
    if (activeFilters.career) params.set('career', activeFilters.career);
    if (activeFilters.skills.length) params.set('skills', activeFilters.skills.join(','));
    if (activeFilters.identity) params.set('minIdentity', activeFilters.identity);
    if (append && cursor) params.set('cursor', cursor);
    params.set('limit', '20');
    resultStatus.textContent = append ? 'Loading more people…' : 'Searching…';
    const r = await api('/api/v1/candidates?' + params.toString());
    if (id !== requestId) return;
    busy = false;
    searchButton.disabled = false;
    moreButton.disabled = false;
    if (!r.ok) {
      resultStatus.textContent = '';
      const code = r.data?.error?.code;
      if (r.status === 0) setListError('You seem to be offline. Connect and try again.');
      else {
        setListError(r.data?.error?.message || 'We could not search for people. Try again.');
        if (code === 'employer_not_approved') listError.append(' ', h('a', { class: 'inline', href: '/hire' }, 'See where your approval stands'));
      }
      return;
    }
    const items = r.data.items || [];
    const rows = items.map(rowFor);
    if (rows.length) results.append(...rows);
    cursor = r.data.next;
    const n = results.childElementCount;
    resultStatus.textContent = !n ? 'Nobody matches yet. Try fewer skills or a different career.'
      : r.data.capped && !cursor ? 'You are seeing the first 100 people. Choose a career or skills to narrow your search.'
      : `${n} ${n === 1 ? 'person' : 'people'} shown`;
    moreWrap.replaceChildren(...(cursor ? [moreButton] : []));
    if (append && rows.length) rows[0].focus(); // the button the keyboard was on is gone: carry on from the first new person
  }

  const moreButton = h('button', { class: 'btn ghost', type: 'button', onclick: showMore }, 'Show more people');
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    if (busy) return;
    cursor = null;
    search(false);
  });

  sheet.replaceChildren(
    h('h1', null, 'Find people'),
    h('p', { class: 'muted' }, 'These are people who chose to be found. You see only the badges they chose to show, as they stand today.'),
    form,
    resultStatus,
    results,
    listError,
    moreWrap);
  if (kept && kept.user === store.get().user?.id) restore(kept);
  search(false); // someone who opens this screen sees people at once; the filters narrow them
  return { el: root, title: 'Find people' };
}
