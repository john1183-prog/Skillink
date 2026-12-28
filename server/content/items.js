// Question storage and the review life cycle (design lock 5.4; E39 to E47). Nothing here knows about HTTP.
//   import (CSV) -> in_review -> approve -> live -> (review-by date passes) overdue / (a learner reports it) reported
//   -> review again -> live, or retired.   needs_change sends it back to draft; only its author can send it again.
import { randomBytes } from 'node:crypto';
import { audit } from '../lib/audit.js';
import { CsvError, parseCsv, restore, toCsv } from '../lib/csv.js';
import { HttpError } from '../lib/http.js';
import { COLUMNS, REQUIRED_COLUMNS, validateRow } from './schema.js';
import { loadContent } from './load.js';
import { bumpVersion } from './bank-version.js';

const DAY = 24 * 60 * 60 * 1000;
// How long an approved question stays live before a person must look at it again. Exam questions drift faster (E44).
export const REVIEW_DAYS = { practice: 365, exam: 183 };
export const REVIEWABLE = ['in_review', 'overdue', 'reported'];
export const newId = () => randomBytes(12).toString('base64url');
const MAX_ERRORS = 200;

// ---- Import ----------------------------------------------------------------------------------------------------
// Reads the CSV and checks every row. Nothing is saved unless every row is good (all or nothing, E41), so fixing
// and pasting the whole sheet again is always the way forward. dry: check only.
export function importCsv(ctx, { text, author, dry = false }) {
  const { db, now } = ctx;
  const content = loadContent();
  let parsed;
  try { parsed = parseCsv(text); } catch (e) {
    if (e instanceof CsvError) throw new HttpError(400, 'bad_csv', e.message, { line: e.line, reason: e.code });
    throw e;
  }
  const errors = [];
  const rowError = (row, field, message) => { if (errors.length < MAX_ERRORS) errors.push({ row, field, message }); };
  const header = parsed.header;
  const dupHeader = header.find((h, i) => header.indexOf(h) !== i);
  if (dupHeader) throw new HttpError(400, 'bad_csv', `The column "${dupHeader}" appears twice. Remove one.`, { line: 1, reason: 'duplicate_column' });
  const unknown = header.filter((h) => !COLUMNS.includes(h) && h !== 'reviewer_note'); // the note comes from the sent-back export and is ignored
  if (unknown.length) throw new HttpError(400, 'bad_csv', `Unknown column${unknown.length > 1 ? 's' : ''}: ${unknown.map((u) => `"${u}"`).join(', ')}. Use only: ${COLUMNS.join(', ')}.`, { line: 1, reason: 'unknown_column' });
  const missing = REQUIRED_COLUMNS.filter((c) => !header.includes(c));
  if (missing.length) throw new HttpError(400, 'bad_csv', `The header row is missing: ${missing.join(', ')}.`, { line: 1, reason: 'missing_column' });
  if (!parsed.rows.length) throw new HttpError(400, 'bad_csv', 'There is a header row but no questions under it.', { line: 1, reason: 'no_rows' });

  const skillIds = new Set(content.skills.map((s) => s.id));
  const seen = new Map(); // skill + hash -> first line
  const items = [];
  for (const { line, cells } of parsed.rows) {
    if (cells.length > header.length) { rowError(line, '', `This row has ${cells.length} cells but the header has ${header.length}. A comma inside a cell needs the cell in quotes.`); continue; }
    const row = {};
    header.forEach((h, i) => { row[h] = restore((cells[i] ?? '').replace(/\r\n|\r/g, '\n')).trim(); });
    const res = validateRow(row, { skillIds });
    if (res.errors) { for (const e of res.errors) rowError(line, e.field, e.message); continue; }
    const key = `${res.item.skill_id}:${res.item.stem_hash}`;
    if (seen.has(key)) { rowError(line, 'stem', `Same question as line ${seen.get(key)}. Remove one.`); continue; }
    seen.set(key, line);
    const existing = row.id ? db.prepare('SELECT id, state, author_id FROM items WHERE id = ?').get(row.id) : null;
    if (row.id) {
      if (!existing) { rowError(line, 'id', 'No question has this id. Leave the id blank for a new question.'); continue; }
      if (existing.state !== 'draft' || existing.author_id !== author.id) { rowError(line, 'id', 'Only the author can resend a question the reviewer sent back, and only while it is a draft. Leave the id blank to add a new question.'); continue; }
    }
    const dupe = db.prepare("SELECT id FROM items WHERE skill_id = ? AND stem_hash = ? AND state != 'retired' AND id IS NOT ?").get(res.item.skill_id, res.item.stem_hash, row.id || null);
    if (dupe) { rowError(line, 'stem', 'This question is already in the bank. Edit the existing one instead, or retire it first.'); continue; }
    items.push({ ...res.item, id: row.id || newId(), line, isUpdate: Boolean(existing) });
  }
  if (errors.length) return { ok: false, imported: 0, checked: parsed.rows.length, errors, moreErrors: errors.length >= MAX_ERRORS };
  if (dry) return { ok: true, imported: 0, checked: parsed.rows.length, valid: items.length, errors: [] };
  const t = now();
  db.exec('BEGIN IMMEDIATE');
  try {
    for (const it of items) {
      if (it.isUpdate) {
        db.prepare("UPDATE items SET state = 'in_review', skill_id = ?, kind = ?, body = ?, answer_key = ?, explanation = ?, sources = ?, difficulty = ?, bank = ?, ai_assisted = ?, stem_hash = ?, updated_at = ? WHERE id = ?")
          .run(it.skill_id, it.kind, JSON.stringify(it.body), JSON.stringify(it.answer_key), it.explanation, JSON.stringify(it.sources), it.difficulty, it.bank, it.ai_assisted, it.stem_hash, t, it.id);
      } else {
        db.prepare("INSERT INTO items (id, state, skill_id, kind, body, answer_key, explanation, sources, difficulty, bank, author_id, ai_assisted, created_at, updated_at, stem_hash) VALUES (?, 'in_review', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)")
          .run(it.id, it.skill_id, it.kind, JSON.stringify(it.body), JSON.stringify(it.answer_key), it.explanation, JSON.stringify(it.sources), it.difficulty, it.bank, author.id, it.ai_assisted, t, t, it.stem_hash);
      }
    }
    audit(ctx, { actorId: author.id, actorRole: author.role, action: 'items.import', subjectType: 'import', subjectId: newId(), detail: { count: items.length, ids: items.map((i) => i.id) } });
    db.exec('COMMIT');
  } catch (e) {
    db.exec('ROLLBACK');
    throw e;
  }
  return { ok: true, imported: items.length, checked: parsed.rows.length, ids: items.map((i) => i.id), errors: [] };
}

// ---- Review -----------------------------------------------------------------------------------------------------
const parseRow = (r) => ({
  id: r.id, state: r.state, skillId: r.skill_id, kind: r.kind, bank: r.bank, difficulty: r.difficulty, authorId: r.author_id,
  aiAssisted: Boolean(r.ai_assisted), body: JSON.parse(r.body), answerKey: JSON.parse(r.answer_key), explanation: r.explanation,
  sources: JSON.parse(r.sources), reviewBy: r.review_by, createdAt: r.created_at, updatedAt: r.updated_at,
});

// The next question for this reviewer: never one they wrote. Reported first (it may be wrong), then overdue, then new.
export function reviewNext(ctx, reviewer, skillId) {
  const { db } = ctx;
  const where = `state IN ('in_review', 'overdue', 'reported') AND author_id != ?${skillId ? ' AND skill_id = ?' : ''}`;
  const args = skillId ? [reviewer.id, skillId] : [reviewer.id];
  const row = db.prepare(`SELECT * FROM items WHERE ${where} ORDER BY CASE state WHEN 'reported' THEN 0 WHEN 'overdue' THEN 1 ELSE 2 END, created_at, rowid LIMIT 1`).get(...args);
  const remaining = db.prepare(`SELECT COUNT(*) AS n FROM items WHERE ${where}`).get(...args).n;
  if (!row) return { item: null, remaining: 0 };
  const lastNotes = db.prepare('SELECT decision, note, at FROM item_reviews WHERE item_id = ? ORDER BY at DESC, rowid DESC LIMIT 3').all(row.id);
  return { item: { ...parseRow(row), history: lastNotes }, remaining };
}

export function decide(ctx, { itemId, reviewer, decision, bank, note }) {
  const { db, now } = ctx;
  if (!['approve', 'needs_change', 'retire'].includes(decision)) throw new HttpError(400, 'bad_decision', 'Decision must be approve, needs_change or retire.');
  const text = typeof note === 'string' ? note.trim() : '';
  if (text.length < 3) throw new HttpError(400, 'note_required', 'Write a short note. Every decision needs one.');
  if (text.length > 1000) throw new HttpError(400, 'note_too_long', 'Keep the note under 1000 characters.');
  if (decision === 'approve' && bank !== undefined && !['practice', 'exam'].includes(bank)) throw new HttpError(400, 'bank_required', 'Choose the practice or the exam bank.');
  db.exec('BEGIN IMMEDIATE');
  try {
    const row = db.prepare('SELECT * FROM items WHERE id = ?').get(itemId);
    if (!row) throw new HttpError(404, 'not_found', 'No such question.');
    if (row.author_id === reviewer.id) throw new HttpError(403, 'reviewer_is_author', 'You wrote this question, so someone else must review it.');
    if (decision === 'retire' ? !['in_review', 'overdue', 'reported', 'live'].includes(row.state) : !REVIEWABLE.includes(row.state)) {
      throw new HttpError(409, 'bad_transition', `A question that is ${row.state.replace('_', ' ')} cannot be ${decision === 'approve' ? 'approved' : decision === 'retire' ? 'retired' : 'sent back'} now.`);
    }
    const t = now();
    let next = row.state;
    let finalBank = row.bank;
    let reviewBy = row.review_by;
    if (decision === 'approve') {
      finalBank = bank ?? row.bank;
      if (!finalBank) throw new HttpError(400, 'bank_required', 'Choose the practice or the exam bank.');
      next = 'live';
      reviewBy = t + REVIEW_DAYS[finalBank] * DAY;
      const version = finalBank === 'exam' ? bumpVersion(ctx, row.skill_id) : null; // the pool changes, so its version moves (E49)
      db.prepare("UPDATE items SET state = 'live', bank = ?, review_by = ?, bank_version = ?, updated_at = ? WHERE id = ?").run(finalBank, reviewBy, version, t, itemId);
    } else if (decision === 'needs_change') {
      next = 'draft';
      db.prepare("UPDATE items SET state = 'draft', review_by = NULL, updated_at = ? WHERE id = ?").run(t, itemId);
    } else {
      next = 'retired';
      if (row.state === 'live' && row.bank === 'exam') bumpVersion(ctx, row.skill_id);
      db.prepare("UPDATE items SET state = 'retired', updated_at = ? WHERE id = ?").run(t, itemId);
    }
    db.prepare('INSERT INTO item_reviews (id, item_id, reviewer_id, decision, note, at) VALUES (?, ?, ?, ?, ?, ?)').run(newId(), itemId, reviewer.id, decision, text, t);
    audit(ctx, { actorId: reviewer.id, actorRole: reviewer.role, action: `review.${decision}`, subjectType: 'question', subjectId: itemId, detail: { from: row.state, to: next, bank: finalBank } });
    db.exec('COMMIT');
    return { id: itemId, state: next, bank: finalBank, reviewBy: next === 'live' ? reviewBy : null };
  } catch (e) {
    db.exec('ROLLBACK');
    throw e;
  }
}

// ---- Expiry and reports ----------------------------------------------------------------------------------
// Live questions whose review-by date has passed become overdue and leave the exam pools. Safe to run any time, any
// number of times. The exam pool also checks the date itself, so a late job never lets a stale question through.
export function expireOverdue(ctx) {
  const { db, now } = ctx;
  const t = now();
  const rows = db.prepare("SELECT id, skill_id, bank FROM items WHERE state = 'live' AND review_by IS NOT NULL AND review_by <= ?").all(t);
  if (!rows.length) return 0;
  db.exec('BEGIN IMMEDIATE');
  try {
    for (const skill of new Set(rows.filter((r) => r.bank === 'exam').map((r) => r.skill_id))) bumpVersion(ctx, skill);
    db.prepare("UPDATE items SET state = 'overdue', updated_at = ? WHERE state = 'live' AND review_by IS NOT NULL AND review_by <= ?").run(t, t);
    audit(ctx, { actorId: null, actorRole: 'system', action: 'items.expire', subjectType: 'job', subjectId: 'review-by', detail: { count: rows.length, ids: rows.map((r) => r.id) } });
    db.exec('COMMIT');
  } catch (e) { db.exec('ROLLBACK'); throw e; }
  return rows.length;
}

// A learner's report puts a live question out of every pool until a person has looked (chats 6 and 7 call this).
export function markReported(ctx, itemId, actor = { id: null, role: 'system' }) {
  const { db, now } = ctx;
  const before = db.prepare("SELECT skill_id, bank FROM items WHERE id = ? AND state = 'live'").get(itemId);
  const r = db.prepare("UPDATE items SET state = 'reported', updated_at = ? WHERE id = ? AND state = 'live'").run(now(), itemId);
  if (r.changes && before?.bank === 'exam') bumpVersion(ctx, before.skill_id);
  if (r.changes) audit(ctx, { actorId: actor.id, actorRole: actor.role, action: 'items.reported', subjectType: 'question', subjectId: itemId });
  return r.changes === 1;
}

// Items per skill against the 4-times rule: an exam bank at least 4 times the paper length, never below 3 times.
export function contentReport(ctx) {
  const { db, now } = ctx;
  const t = now();
  const content = loadContent();
  const count = db.prepare("SELECT skill_id, bank, state, COUNT(*) AS n FROM items GROUP BY skill_id, bank, state").all();
  const by = (skill, pred) => count.filter((c) => c.skill_id === skill && pred(c)).reduce((a, c) => a + c.n, 0);
  const live = db.prepare("SELECT skill_id, COUNT(*) AS n FROM items WHERE bank = 'exam' AND state = 'live' AND review_by > ? GROUP BY skill_id").all(t);
  const liveExam = Object.fromEntries(live.map((r) => [r.skill_id, r.n]));
  const skills = content.skills.map((s) => {
    const need = s.paper * 4;
    const floor = s.paper * 3;
    const have = liveExam[s.id] ?? 0;
    return {
      skillId: s.id, name: s.name, paper: s.paper, need, floor, liveExam: have,
      status: have >= need ? 'ok' : have >= floor ? 'floor' : 'short',
      shortBy: Math.max(0, need - have),
      proposedExam: by(s.id, (c) => c.bank === 'exam' && ['in_review', 'overdue', 'reported', 'draft'].includes(c.state)),
      livePractice: by(s.id, (c) => c.bank === 'practice' && c.state === 'live'),
      waiting: by(s.id, (c) => REVIEWABLE.includes(c.state)),
      overdue: by(s.id, (c) => c.state === 'overdue'),
    };
  });
  return { at: t, rule: 'Aim for an exam bank 4 times the length of one exam. An exam cannot open with less than 3 times.', skills, ready: skills.every((s) => s.status !== 'short') };
}

// ---- Lists ------------------------------------------------------------------------------------------------------
export function listItems(ctx, { state, skillId, bank, limit = 20, cursor }) {
  const { db } = ctx;
  const n = Math.min(Math.max(Number.parseInt(limit, 10) || 20, 1), 50);
  const where = [];
  const args = [];
  if (state) { where.push('state = ?'); args.push(state); }
  if (skillId) { where.push('skill_id = ?'); args.push(skillId); }
  if (bank) { where.push('bank = ?'); args.push(bank); }
  if (cursor) {
    let c;
    try { c = JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8')); } catch { throw new HttpError(400, 'bad_cursor', 'That page marker is not valid.'); }
    if (!Number.isInteger(c?.t) || typeof c?.i !== 'string') throw new HttpError(400, 'bad_cursor', 'That page marker is not valid.');
    where.push('(created_at, id) > (?, ?)'); args.push(c.t, c.i);
  }
  const rows = db.prepare(`SELECT * FROM items ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY created_at, id LIMIT ?`).all(...args, n + 1);
  const page = rows.slice(0, n);
  const items = page.map((r) => { const p = parseRow(r); return { id: p.id, state: p.state, skillId: p.skillId, kind: p.kind, bank: p.bank, difficulty: p.difficulty, stem: p.body.stem, reviewBy: p.reviewBy, aiAssisted: p.aiAssisted, createdAt: p.createdAt }; });
  const last = page[page.length - 1];
  return { items, next: rows.length > n && last ? Buffer.from(JSON.stringify({ t: last.created_at, i: last.id })).toString('base64url') : null };
}

// The author's own questions that were sent back, as a CSV they can fix and paste again (formulas neutralised).
export function sentBackCsv(ctx, authorId) {
  const { db } = ctx;
  const rows = db.prepare("SELECT * FROM items WHERE author_id = ? AND state = 'draft' ORDER BY created_at, id").all(authorId);
  const header = [...COLUMNS, 'reviewer_note'];
  const out = rows.map((r) => {
    const p = parseRow(r);
    const note = db.prepare('SELECT note FROM item_reviews WHERE item_id = ? ORDER BY at DESC, rowid DESC LIMIT 1').get(r.id)?.note ?? '';
    return toRow(p, note, header);
  });
  return toCsv(header, out);
}

function toRow(p, note, header) {
  const v = { id: p.id, skill: p.skillId, kind: p.kind, bank: p.bank ?? '', difficulty: p.difficulty, stem: p.body.stem, source: p.sources[0] ?? '', explanation: p.explanation, ai: p.aiAssisted ? 'yes' : 'no', reviewer_note: note };
  if (p.body.code) v.code = p.body.code;
  if (p.kind === 'order') { const right = p.answerKey.order.map((pos) => p.body.lines[pos]); right.forEach((l, i) => { v['abcdef'[i]] = l; }); }
  else if (p.kind === 'calc') {
    v.params = Object.entries(p.body.params).map(([k, q]) => `${k}=${q.min}..${q.max}/${q.step}`).join('; ');
    v.formula = p.answerKey.formula; v.wrong = p.answerKey.wrong.join('; '); v.unit = p.body.unit ?? ''; v.decimals = p.body.decimals ?? '';
  } else { p.body.options.forEach((o, i) => { v['abcd'[i]] = o; }); v.answer = 'abcd'[p.answerKey.correct]; }
  return header.map((h) => v[h] ?? '');
}
