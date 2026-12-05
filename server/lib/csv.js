// CSV in and out for staff tools (E40). Written by hand, strict, and bounded:
//  - in: a size cap, a row cap, a column cap, a cell-length cap, and a cap on how many lines one quoted cell may
//    span, so one stray quote cannot swallow the whole paste ("quote bomb"). Every refusal names the line.
//  - out: any cell that a spreadsheet could read as a formula is prefixed with an apostrophe; the importer takes
//    that apostrophe off again, so a round trip gives back exactly what was typed.
export class CsvError extends Error {
  constructor(code, line, message) { super(message); this.name = 'CsvError'; this.code = code; this.line = line; }
}

export const CSV_LIMITS = Object.freeze({ maxBytes: 1_000_000, maxRows: 500, maxCols: 30, maxCell: 5000, maxCellLines: 40 });

// Pasting from Google Sheets or Excel gives tabs, so the first line decides: a tab and no comma means tabs.
function delimiterOf(text) {
  const first = text.slice(0, text.search(/\r\n|\r|\n|$/));
  return first.includes('\t') && !first.includes(',') ? '\t' : ',';
}

// Returns { header: [string], rows: [{ line, cells: [string] }] }. `line` is the 1-based line the row starts on.
export function parseCsv(input, limits = CSV_LIMITS) {
  const lim = { ...CSV_LIMITS, ...limits };
  let text = String(input ?? '');
  if (Buffer.byteLength(text, 'utf8') > lim.maxBytes) throw new CsvError('too_large', 1, `That is more than ${Math.round(lim.maxBytes / 1000)} KB. Split it into smaller pastes.`);
  if (text.charCodeAt(0) === 0xFEFF) text = text.slice(1);
  // Control characters other than tab, CR and LF have no place in questions.
  const bad = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/.exec(text);
  if (bad) throw new CsvError('control_char', text.slice(0, bad.index).split(/\r\n|\r|\n/).length, 'There is a hidden control character here. Delete the cell and type it again.');
  const d = delimiterOf(text);
  const records = [];
  let cells = [];
  let cell = '';
  let line = 1;
  let startLine = 1;
  let i = 0;
  const n = text.length;
  const endCell = () => {
    if (cell.length > lim.maxCell) throw new CsvError('cell_too_long', startLine, `A cell is longer than ${lim.maxCell} characters. Shorten it.`);
    cells.push(cell);
    if (cells.length > lim.maxCols) throw new CsvError('too_many_columns', startLine, `More than ${lim.maxCols} columns. Check that the commas are inside quotes.`);
    cell = '';
  };
  const endRow = () => {
    endCell();
    if (!(cells.length === 1 && cells[0] === '')) {
      records.push({ line: startLine, cells });
      if (records.length > lim.maxRows + 1) throw new CsvError('too_many_rows', line, `More than ${lim.maxRows} questions in one paste. Split it.`);
    }
    cells = [];
  };
  while (i < n) {
    // Start of a cell.
    if (text[i] === '"') {
      const openedAt = line;
      i++;
      let closed = false;
      while (i < n) {
        const c = text[i];
        if (c === '"') {
          if (text[i + 1] === '"') { cell += '"'; i += 2; continue; }
          i++; closed = true; break;
        }
        if (c === '\n' || c === '\r') {
          if (c === '\r' && text[i + 1] === '\n') i++;
          line++;
          if (line - openedAt >= lim.maxCellLines) throw new CsvError('quote_bomb', openedAt, `A quoted cell that starts on line ${openedAt} runs on for ${lim.maxCellLines} lines. A quote is probably missing at its end.`);
          cell += '\n'; i++; continue;
        }
        cell += c; i++;
        if (cell.length > lim.maxCell) throw new CsvError('cell_too_long', openedAt, `A cell is longer than ${lim.maxCell} characters, or a quote is missing at its end (line ${openedAt}).`);
      }
      if (!closed) throw new CsvError('unterminated_quote', openedAt, `The quote opened on line ${openedAt} is never closed. Add the closing quote.`);
      if (i < n && text[i] !== d && text[i] !== '\n' && text[i] !== '\r') throw new CsvError('stray_quote', line, `Line ${line}: text after a closing quote. Double any quote inside a cell ("") or remove the extra text.`);
    } else {
      while (i < n && text[i] !== d && text[i] !== '\n' && text[i] !== '\r') {
        if (text[i] === '"') throw new CsvError('stray_quote', line, `Line ${line}: a quote in the middle of a cell. Put the whole cell in quotes and double any quote inside ("").`);
        cell += text[i]; i++;
      }
    }
    if (i >= n) break;
    if (text[i] === d) { endCell(); i++; if (i >= n) break; continue; }
    // A line break ends the row.
    endRow();
    if (text[i] === '\r' && text[i + 1] === '\n') i++;
    i++; line++; startLine = line;
  }
  if (cells.length || cell.length || (n && text[n - 1] === d)) endRow();
  if (!records.length) throw new CsvError('empty', 1, 'Nothing to import. Paste the header row and at least one question.');
  const header = records[0].cells.map((h) => h.trim().toLowerCase());
  return { header, rows: records.slice(1) };
}

// ---- Export: formula-injection neutralised ----------------------------------------------------------------------
const TRIGGER = /^'*(?:[\t\r\n ]*[=+\-@]|[\t\r\n])/;
export const neutralise = (v) => {
  const s = v === null || v === undefined ? '' : String(v);
  return TRIGGER.test(s) ? `'${s}` : s;
};
// Takes the apostrophe off again when a cell was exported by neutralise().
export const restore = (s) => (s[0] === "'" && TRIGGER.test(s.slice(1)) ? s.slice(1) : s);

const quote = (s) => (/[",\r\n]/.test(s) || s.startsWith("'") ? `"${s.replace(/"/g, '""')}"` : s);
export const csvCell = (v) => quote(neutralise(v));
export function toCsv(header, rows) {
  return [header.map(csvCell).join(','), ...rows.map((r) => header.map((_, i) => csvCell(r[i])).join(','))].join('\r\n') + '\r\n';
}
