// Withdrawals, kept outside the database so that restoring an older backup cannot undo them (E137). One JSON line each:
// random ids and a time, never a name or an email. Written before the change is committed where there is a transaction.
import { appendFileSync, readFileSync, renameSync, writeFileSync } from 'node:fs';

export const LEDGER_NAME = 'withdrawals.jsonl';
export const LEDGER_KEEP_DAYS = 40; // longer than the 35 days a backup is kept

export const fileLedger = (file, now) => ({
  note(kind, data) { appendFileSync(file, `${JSON.stringify({ at: now(), kind, ...data })}\n`, { mode: 0o600, flush: true }); },
  prune() {
    const cut = now() - LEDGER_KEEP_DAYS * 86_400_000;
    const all = readLedger(file);
    const kept = all.filter((e) => e.at >= cut);
    if (kept.length === all.length) return;
    writeFileSync(`${file}.new`, kept.map((e) => `${JSON.stringify(e)}\n`).join(''), { mode: 0o600, flush: true });
    renameSync(`${file}.new`, file);
  },
});

// A line cut short by a crash is skipped; every complete line counts.
export function readLedger(file) {
  let text = '';
  try { text = readFileSync(file, 'utf8'); } catch (err) { if (err.code !== 'ENOENT') throw err; }
  return text.split('\n').flatMap((line) => { try { return line ? [JSON.parse(line)] : []; } catch { return []; } });
}

export const note = (ctx, kind, data) => ctx.ledger?.note(kind, data);
