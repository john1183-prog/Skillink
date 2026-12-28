import { h } from '../core/dom.js';
import { api } from '../core/api.js';
import { band } from '../ui/band.js';
import { staffNav } from '../ui/staff-nav.js';
import { toast } from '../ui/toast.js';
import { sessionEnded } from '../ui/staff-kit.js';

const HEADER = 'id,skill,kind,bank,difficulty,stem,code,a,b,c,d,e,f,answer,params,formula,wrong,unit,decimals,explanation,source,ai';

// Paste a sheet, check it, fix what it points at, import. Nothing is saved until every row is good, so the way
// forward after an error is always: fix the row and paste the whole sheet again.
export default async function staffImport({ navigate }) {
  const sheetBox = h('textarea', { id: 'sheet', rows: '10', spellcheck: 'false', autocomplete: 'off', placeholder: 'Paste the header row and your questions here (from a spreadsheet or a CSV file).' });
  const out = h('div', { 'aria-live': 'polite' });
  const file = h('input', { type: 'file', id: 'file', accept: '.csv,text/csv,text/plain' });
  let checked = null; // the exact text that passed the check
  const checkBtn = h('button', { class: 'btn', type: 'button', onclick: () => run(true) }, 'Check');

  file.addEventListener('change', async () => {
    const f = file.files && file.files[0];
    file.value = ''; // so choosing the same file again, after fixing it, is noticed
    if (!f) return;
    if (f.size > 1_000_000) { show(h('p', { class: 'err', role: 'alert' }, 'That file is over 1 MB. Split it into smaller sheets.')); return; }
    sheetBox.value = await f.text();
    sheetBox.dispatchEvent(new Event('input'));
  });
  sheetBox.addEventListener('input', () => { if (checked !== null && sheetBox.value !== checked) { checked = null; out.replaceChildren(); } });

  // Results can sit below a long textarea, so bring them into view (no animation).
  const show = (...nodes) => { out.replaceChildren(...nodes); out.scrollIntoView({ block: 'nearest' }); };

  async function run(dry) {
    const text = sheetBox.value;
    if (!text.trim()) { show(h('p', { class: 'err', role: 'alert' }, 'Paste your sheet first.')); sheetBox.focus(); return; }
    checkBtn.disabled = true;
    show(h('p', { class: 'muted', role: 'status' }, dry ? 'Checking…' : 'Importing…'));
    const res = await fetch(`/api/v1/staff/import${dry ? '?dry=1' : ''}`, { method: 'POST', headers: { 'Content-Type': 'text/csv' }, body: text, credentials: 'same-origin' }).then(async (r) => ({ ok: r.ok, status: r.status, data: await r.json().catch(() => null) }), () => ({ ok: false, status: 0, data: null }));
    checkBtn.disabled = false;
    if (res.status === 401) return sessionEnded(navigate);
    if (res.status === 0) return show(h('p', { class: 'err', role: 'alert' }, 'No connection. Your sheet is still here. Try again.'));
    if (res.status === 422) return show(errors(res.data.error));
    if (!res.ok) return show(h('p', { class: 'err', role: 'alert' }, res.data?.error?.message || 'That did not work. Try again.'));
    if (!dry) {
      checked = null; sheetBox.value = '';
      toast(`Imported ${res.data.imported} question${res.data.imported === 1 ? '' : 's'}. They are waiting for review.`);
      return show(h('p', null, `Imported ${res.data.imported}. A different reviewer must approve each one before it goes live.`), h('div', { class: 'actions' }, h('a', { class: 'btn ghost', href: '/staff/report' }, 'Bank report')));
    }
    checked = text;
    const n = res.data.valid;
    show(h('p', { class: 'good-line', role: 'status' }, `All ${n} question${n === 1 ? ' is' : 's are'} good. Nothing is saved yet.`),
      h('div', { class: 'actions' }, h('button', { class: 'btn', type: 'button', onclick: () => run(false) }, `Import ${n} question${n === 1 ? '' : 's'}`)));
  }

  function errors(error) {
    const list = error.errors || [];
    const rows = new Set(list.map((e) => e.row));
    const wrap = h('div', { class: 'table-wrap', tabindex: '0', role: 'region', 'aria-label': 'Problems found' },
      h('table', { class: 'grid errors' }, h('thead', null, h('tr', null, ['Line', 'Column', 'What to do'].map((t) => h('th', { scope: 'col' }, t)))),
        h('tbody', null, list.map((e) => h('tr', null, h('td', null, String(e.row)), h('td', null, e.field || '–'), h('td', null, e.message))))));
    return h('div', null, h('p', { class: 'err', role: 'alert' }, `${list.length} problem${list.length === 1 ? '' : 's'} in ${rows.size} row${rows.size === 1 ? '' : 's'}${list.length >= 200 ? ' (showing the first 200)' : ''}. Nothing was imported. Fix them and check again.`), wrap);
  }

  const help = h('details', { class: 'help-box' }, h('summary', null, 'Columns and rules'),
    h('p', null, 'One question per row. The header row must have at least: skill, kind, bank, stem, explanation, source. Tabs or commas both work.'),
    h('pre', { class: 'code-block' }, HEADER),
    h('ul', { class: 'plain' },
      h('li', null, 'kind: mcq, predict, spot_bug (options a to d and answer a to d; predict and spot_bug also need code), order (lines a to f written in the right order, 3 to 6 of them) or calc.'),
      h('li', null, 'calc: write the question with changing numbers in curly brackets, like {R}. params: R=2..10/2 (smallest..largest/step, separate with semicolons). formula: V / R. wrong: three wrong formulas separated by semicolons. unit and decimals are optional.'),
      h('li', null, 'bank: practice is public on the phone with its answers. exam never leaves the server. The reviewer makes the final choice.'),
      h('li', null, 'ai: write yes if an AI tool drafted it. You still cannot review your own question.'),
      h('li', null, 'Leave id blank. To fix a question that was sent back, download it below, correct it and paste it again with its id.')));

  const sheet = h('section', { class: 'sheet staff' }, h('h1', null, 'Import questions'), staffNav('/staff/import'),
    h('p', null, 'Paste up to 500 questions. They go to review, and a different reviewer must approve each one.'),
    help,
    h('div', { class: 'field' }, h('label', { for: 'sheet' }, 'Your sheet'), sheetBox),
    h('div', { class: 'field' }, h('label', { for: 'file' }, 'Or choose a CSV file'), file),
    h('div', { class: 'actions' }, checkBtn, h('a', { class: 'btn ghost', href: '/api/v1/staff/items/mine.csv', download: 'sent-back.csv' }, 'Download my sent-back questions')),
    out);
  return { el: h('div', null, band({ slim: true }), sheet), title: 'Import questions', chrome: false };
}
