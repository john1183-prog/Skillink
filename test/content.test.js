import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { openDb } from '../server/lib/db.js';
import { COLUMNS, ContentError, scramble, validateContent, validateRow } from '../server/content/schema.js';
import { loadContent, seedPath } from '../server/content/load.js';
import { REVIEW_DAYS, contentReport, decide, expireOverdue, importCsv, listItems, markReported, reviewNext, sentBackCsv } from '../server/content/items.js';
import { practicePack } from '../server/content/practice.js';
import { examPool } from '../server/content/exam-bank.js';
import { toCsv } from '../server/lib/csv.js';
import { HttpError } from '../server/lib/http.js';
import { mulberry32 } from '../web/js/shared/expr.js';

const DAY = 86_400_000;
const skillIds = new Set(loadContent().skills.map((s) => s.id));
const setup = (start = 1_800_000_000_000) => {
  const clock = { t: start };
  return { ctx: { db: openDb(':memory:'), now: () => clock.t }, clock };
};
const ann = { id: 'ann', role: 'reviewer' };
const bob = { id: 'bob', role: 'reviewer' };
const row = (o = {}) => ({ skill: 'python-basics', kind: 'mcq', bank: 'practice', stem: 'Which keyword defines a function?', a: 'def', b: 'func', c: 'fn', d: 'lambda only', answer: 'a', explanation: 'def starts a function definition.', source: 'Python docs, tutorial', ...o });
const csv = (rows) => toCsv(COLUMNS, rows.map((r) => COLUMNS.map((c) => r[c] ?? '')));
const errs = (r, ids = skillIds) => validateRow(r, { skillIds: ids }).errors?.map((e) => e.field) ?? [];

// ---- Files and seed ----------------------------------------------------------------------------------------------
test('the skills and career files validate, and a broken graph is refused with a reason', () => {
  const { skills, careers, index } = loadContent();
  assert.equal(skills.length, 13);
  assert.equal(careers[0].id, 'data-analyst');
  assert.equal(index.byId.size, 13);
  const base = skills.map(({ paper, ...s }) => s);
  assert.throws(() => validateContent({ skills: base.map((s) => (s.id === 'statistics' ? { ...s, prereqs: ['ml-basics'] } : s)), careers: [] }), (e) => e instanceof ContentError && /cycle|Skill graph/.test(e.message));
  assert.throws(() => validateContent({ skills: base, careers: [{ id: 'x-y', name: 'Xy', summary: 'Ten chars at least.', required: ['nope'] }] }), /not in skills.json/);
  assert.throws(() => validateContent({ skills: base, careers: [{ id: 'x-y', name: 'Xy', summary: 'Ten chars at least.', required: ['sql-basics'], preferred: ['sql-basics'] }] }), /both required and preferred/);
});

test('the seed validates, imports cleanly and arrives in review, never live', () => {
  const { ctx } = setup();
  const text = readFileSync(seedPath('data-analyst.csv'), 'utf8');
  const dry = importCsv(ctx, { text, author: { id: 'seed', role: 'system' }, dry: true });
  assert.equal(dry.ok, true, JSON.stringify(dry.errors));
  assert.equal(dry.valid, 16);
  const res = importCsv(ctx, { text, author: { id: 'seed', role: 'system' } });
  assert.equal(res.imported, 16);
  assert.equal(ctx.db.prepare("SELECT COUNT(*) AS n FROM items WHERE state = 'in_review'").get().n, 16);
  assert.equal(ctx.db.prepare("SELECT COUNT(*) AS n FROM items WHERE state = 'live'").get().n, 0);
  assert.equal(practicePack(ctx, 'python-basics').items.length, 0, 'nothing reaches learners before a reviewer approves it');
  assert.equal(ctx.db.prepare('SELECT COUNT(*) AS n FROM items WHERE ai_assisted = 1').get().n, 6);
  // Importing the same sheet again is refused as duplicates, with a line for each.
  const again = importCsv(ctx, { text, author: { id: 'seed', role: 'system' } });
  assert.equal(again.ok, false);
  assert.equal(again.errors.length, 16);
});

// ---- The validator -----------------------------------------------------------------------------------------------
test('a good row of every kind is accepted', () => {
  const ok = [
    row(),
    row({ kind: 'predict', code: 'print(1)', stem: 'What prints?' }),
    row({ kind: 'spot_bug', code: 'x = 1 +', stem: 'What is wrong?' }),
    { skill: 'data-viz', kind: 'order', bank: 'exam', stem: 'Order these.', a: 'one', b: 'two', c: 'three', explanation: 'Because.', source: 'Original, test' },
    { skill: 'statistics', kind: 'calc', bank: 'exam', stem: 'Add {a} and {b}.', params: 'a=1..9/1; b=10..90/10', formula: 'a + b', wrong: 'a * b; a - b; b - a - 1', explanation: 'Sum.', source: 'Original, test' },
  ];
  for (const r of ok) assert.equal(errs(r).length, 0, JSON.stringify(validateRow(r, { skillIds }).errors));
});

test('every rule gives a message that says what to do', () => {
  const bad = (o) => validateRow(row(o), { skillIds }).errors ?? [];
  const f = (o) => bad(o).map((e) => e.field);
  assert.ok(f({ skill: 'cooking' }).includes('skill'));
  assert.ok(f({ kind: 'essay' }).includes('kind'));
  assert.ok(f({ bank: 'both' }).includes('bank'));
  assert.ok(f({ difficulty: '4' }).includes('difficulty'));
  assert.ok(f({ stem: '' }).includes('stem'));
  assert.ok(f({ stem: 'x'.repeat(601) }).includes('stem'));
  assert.ok(f({ explanation: '' }).includes('explanation'));
  assert.ok(f({ source: '' }).includes('source'));
  assert.ok(f({ source: 'http://example.com' }).includes('source'));
  assert.ok(f({ ai: 'maybe' }).includes('ai'));
  assert.ok(f({ d: '' }).includes('d'));
  assert.ok(f({ b: 'def' }).includes('a'), 'two equal options');
  assert.ok(f({ answer: 'e' }).includes('answer'));
  assert.ok(f({ kind: 'predict' }).includes('code'));
  assert.ok(f({ formula: 'a + 1' }).includes('formula'), 'a column the kind does not use is an error, not silently dropped');
  for (const e of bad({ skill: 'cooking' })) assert.ok(e.message.length > 20 && /[.]$/.test(e.message));
});

test('calc: bad formulas, unknown names, unused numbers and colliding answers are all caught', () => {
  const calc = (o) => ({ skill: 'statistics', kind: 'calc', bank: 'exam', stem: 'Add {a} and {b}.', params: 'a=1..9/1; b=10..90/10', formula: 'a + b', wrong: 'a * b; a - b; b - a - 1', explanation: 'Sum.', source: 'Original, test', ...o });
  const msgs = (o) => (validateRow(calc(o), { skillIds }).errors ?? []).map((e) => `${e.field}: ${e.message}`).join(' | ');
  assert.match(msgs({ formula: 'a +' }), /formula/);
  assert.match(msgs({ formula: 'a + z' }), /not one of the changing numbers/);
  assert.match(msgs({ stem: 'Add {a} and {q}.' }), /no changing number called q/);
  assert.match(msgs({ stem: 'Add a and b.' }), /at least one changing number/);
  assert.match(msgs({ params: 'a=1..9/1; b=10..90/10; c=1..2/1' }), /c is never used/);
  assert.match(msgs({ params: 'a=1..9/0' }), /step/);
  assert.match(msgs({ params: 'a=9..1/1; b=1..2/1' }), /smallest/);
  assert.match(msgs({ params: 'pi=1..2/1; b=1..2/1' }), /reserved/);
  assert.match(msgs({ wrong: 'a * b; a - b' }), /exactly 3/);
  assert.match(msgs({ wrong: 'a + b; a * b; a - b' }), /come out the same/, 'a wrong formula equal to the right one');
  assert.match(msgs({ params: 'a=1..9/1; b=0..0/1', formula: '1 / b', wrong: 'a; a + 1; a + 2' }), /number|division/);
  assert.match(msgs({ stem: 'Subtract {a} from {b}.', params: 'a=1..5/1; b=1..5/1', formula: 'b - a', wrong: 'a - b; b + a; b * a' }), /come out the same/, 'a = b makes b - a equal 0 and a - b equal 0');
  assert.equal(msgs({}), '');
});

test('order: the stored lines are never in the right order, and the key maps back to it', () => {
  const rnd = mulberry32(3);
  for (let n = 3; n <= 6; n++) {
    for (let k = 0; k < 40; k++) {
      const lines = Array.from({ length: n }, (_, i) => `line ${i} ${Math.floor(rnd() * 1e6)}`);
      const shown = scramble(lines);
      assert.ok(shown.some((v, i) => v !== i), 'never the right order');
      const r = validateRow({ skill: 'data-viz', kind: 'order', bank: 'exam', stem: 'Order.', explanation: 'x', source: 'Original, test', ...Object.fromEntries(lines.map((l, i) => ['abcdef'[i], l])) }, { skillIds });
      assert.equal(r.errors, undefined);
      assert.deepEqual(r.item.answer_key.order.map((pos) => r.item.body.lines[pos]), lines);
    }
  }
});

// ---- Import: 100 rows, row-level errors, all or nothing ------------------------------------------------------
test('UX bar: 100 questions in one paste show row-level errors and save nothing until all are good', () => {
  const { ctx } = setup();
  const rows = Array.from({ length: 100 }, (_, i) => row({ stem: `Question number ${i} about functions?` }));
  const badAt = new Map([[7, { skill: 'nope' }], [20, { answer: 'z' }], [33, { d: '' }], [50, { source: '' }], [64, { kind: 'calc' }], [88, { explanation: '' }], [99, { bank: '' }]]);
  badAt.forEach((o, i) => { rows[i] = { ...rows[i], ...o }; });
  const text = csv(rows);
  const res = importCsv(ctx, { text, author: ann });
  assert.equal(res.ok, false);
  assert.equal(res.imported, 0);
  assert.equal(res.checked, 100);
  // Line numbers are the lines of the paste: the header is line 1, so question i is on line i + 2.
  const lines = new Set(res.errors.map((e) => e.row));
  assert.deepEqual([...lines].sort((a, b) => a - b), [...badAt.keys()].map((i) => i + 2).sort((a, b) => a - b));
  assert.ok(res.errors.every((e) => e.field && e.message));
  assert.equal(ctx.db.prepare('SELECT COUNT(*) AS n FROM items').get().n, 0, 'nothing saved while any row has an error');
  // Fix them and paste the whole sheet again.
  const fixed = rows.map((r, i) => (badAt.has(i) ? row({ stem: r.stem }) : r));
  const good = importCsv(ctx, { text: csv(fixed), author: ann });
  assert.equal(good.ok, true);
  assert.equal(good.imported, 100);
  assert.equal(ctx.db.prepare('SELECT COUNT(*) AS n FROM items').get().n, 100);
});

test('dry run checks and saves nothing; a repeated paste is refused as duplicates', () => {
  const { ctx } = setup();
  const text = csv([row()]);
  assert.equal(importCsv(ctx, { text, author: ann, dry: true }).valid, 1);
  assert.equal(ctx.db.prepare('SELECT COUNT(*) AS n FROM items').get().n, 0);
  assert.equal(importCsv(ctx, { text, author: ann }).imported, 1);
  const again = importCsv(ctx, { text, author: ann });
  assert.equal(again.ok, false);
  assert.match(again.errors[0].message, /already in the bank/);
  const twice = importCsv(ctx, { text: csv([row({ stem: 'Another one?' }), row({ stem: 'another   ONE?' })]), author: ann });
  assert.match(twice.errors[0].message, /Same question as line 2/);
});

test('bad sheets are refused with a line: unknown column, missing column, ragged row, bad quote', () => {
  const { ctx } = setup();
  const refuse = (text, re) => assert.throws(() => importCsv(ctx, { text, author: ann }), (e) => e instanceof HttpError && e.code === 'bad_csv' && re.test(e.message));
  refuse('skill,kind,bank,stem,explanation,source,colour\n', /Unknown column/);
  refuse('skill,kind,stem\nx,y,z\n', /missing/);
  refuse('skill,skill,kind,bank,stem,explanation,source\n', /appears twice/);
  refuse('skill,kind,bank,stem,explanation,source\n', /no questions/);
  refuse('skill,kind,bank,stem,explanation,source\npython-basics,mcq,practice,"never closed\n', /never closed/);
  const ragged = importCsv(ctx, { text: 'skill,kind,bank,stem,explanation,source\na,b,c,d,e,f,g,h\n', author: ann });
  assert.match(ragged.errors[0].message, /8 cells/);
});

test('a formula typed into a question survives an export and a re-import unchanged', () => {
  const { ctx } = setup();
  const stem = '=HYPERLINK("http://evil.test","click") is what a spreadsheet would run';
  importCsv(ctx, { text: csv([row({ stem })]), author: ann });
  const id = ctx.db.prepare('SELECT id FROM items').get().id;
  decide(ctx, { itemId: id, reviewer: bob, decision: 'needs_change', note: 'Reword the stem.' });
  const out = sentBackCsv(ctx, ann.id);
  assert.ok(out.includes(`'=HYPERLINK`), 'neutralised in the export');
  assert.ok(!out.split('\r\n')[1].startsWith('=') && !/(^|,)=HYPERLINK/.test(out), 'no cell starts with a formula');
  assert.match(out, /Reword the stem/);
  // The exported sheet, id and all, goes back in and gives the same stem.
  const back = importCsv(ctx, { text: out, author: ann });
  assert.equal(back.ok, true, JSON.stringify(back.errors));
  assert.equal(JSON.parse(ctx.db.prepare('SELECT body FROM items WHERE id = ?').get(id).body).stem, stem);
});

// ---- Review ---------------------------------------------------------------------------------------------------------
const seedOne = (ctx, author, o = {}) => { importCsv(ctx, { text: csv([row(o)]), author }); return ctx.db.prepare('SELECT id FROM items WHERE author_id = ? ORDER BY created_at DESC, rowid DESC LIMIT 1').get(author.id).id; };

test('UX bar: an author never sees their own item, in the queue or by deciding it', () => {
  const { ctx } = setup();
  const mine = seedOne(ctx, ann, { stem: 'Ann wrote this one?' });
  const theirs = seedOne(ctx, bob, { stem: 'Bob wrote this one?' });
  assert.equal(reviewNext(ctx, ann).item.id, theirs);
  assert.equal(reviewNext(ctx, ann).remaining, 1);
  assert.equal(reviewNext(ctx, bob).item.id, mine);
  assert.equal(reviewNext(ctx, { id: 'cat' }).remaining, 2);
  assert.throws(() => decide(ctx, { itemId: mine, reviewer: ann, decision: 'approve', note: 'Looks right to me.' }), (e) => e.code === 'reviewer_is_author' && e.status === 403);
  assert.equal(ctx.db.prepare('SELECT state FROM items WHERE id = ?').get(mine).state, 'in_review');
  // An AI-assisted draft counts as its submitter's: the submitter still cannot review it.
  const ai = seedOne(ctx, ann, { stem: 'Drafted with an AI tool?', ai: 'yes' });
  assert.equal(ctx.db.prepare('SELECT ai_assisted FROM items WHERE id = ?').get(ai).ai_assisted, 1);
  assert.throws(() => decide(ctx, { itemId: ai, reviewer: ann, decision: 'approve', note: 'fine' }), /wrote this/);
});

test('UX bar: one question clears with one decision, and the rules on notes, banks and states hold', () => {
  const { ctx, clock } = setup();
  const id = seedOne(ctx, ann);
  assert.throws(() => decide(ctx, { itemId: id, reviewer: bob, decision: 'approve', note: '' }), (e) => e.code === 'note_required');
  assert.throws(() => decide(ctx, { itemId: id, reviewer: bob, decision: 'approve', note: '   ' }), (e) => e.code === 'note_required');
  assert.throws(() => decide(ctx, { itemId: id, reviewer: bob, decision: 'maybe', note: 'ok then' }), (e) => e.code === 'bad_decision');
  assert.throws(() => decide(ctx, { itemId: id, reviewer: bob, decision: 'approve', bank: 'both', note: 'ok then' }), (e) => e.code === 'bank_required');
  assert.throws(() => decide(ctx, { itemId: 'nope', reviewer: bob, decision: 'retire', note: 'gone' }), (e) => e.status === 404);
  const r = decide(ctx, { itemId: id, reviewer: bob, decision: 'approve', note: 'Answer checked against the docs.' });
  assert.equal(r.state, 'live');
  assert.equal(r.bank, 'practice');
  assert.equal(r.reviewBy, clock.t + REVIEW_DAYS.practice * DAY);
  assert.throws(() => decide(ctx, { itemId: id, reviewer: bob, decision: 'approve', note: 'again' }), (e) => e.code === 'bad_transition' && e.status === 409);
  assert.throws(() => decide(ctx, { itemId: id, reviewer: bob, decision: 'needs_change', note: 'again' }), (e) => e.code === 'bad_transition');
  assert.equal(ctx.db.prepare('SELECT COUNT(*) AS n FROM item_reviews WHERE item_id = ?').get(id).n, 1, 'a refused decision leaves no row');
  // The reviewer can move it to the other bank when approving, and exam questions get a shorter review-by.
  const id2 = seedOne(ctx, ann, { stem: 'A second question?' });
  const r2 = decide(ctx, { itemId: id2, reviewer: bob, decision: 'approve', bank: 'exam', note: 'Fine for the exam.' });
  assert.equal(r2.bank, 'exam');
  assert.equal(r2.reviewBy, clock.t + REVIEW_DAYS.exam * DAY);
  assert.ok(REVIEW_DAYS.exam < REVIEW_DAYS.practice);
  // Retire a live question.
  assert.equal(decide(ctx, { itemId: id, reviewer: bob, decision: 'retire', note: 'Out of date.' }).state, 'retired');
  assert.equal(reviewNext(ctx, bob).item, null);
});

test('needs_change sends it back to draft; only the author can send it again, then it is in review once more', () => {
  const { ctx } = setup();
  const id = seedOne(ctx, ann);
  decide(ctx, { itemId: id, reviewer: bob, decision: 'needs_change', note: 'Option c is also true.' });
  assert.equal(ctx.db.prepare('SELECT state FROM items WHERE id = ?').get(id).state, 'draft');
  assert.equal(reviewNext(ctx, bob).item, null, 'a draft is not in anyone\u2019s queue');
  const fix = csv([row({ id, c: 'fn()' })]);
  const other = importCsv(ctx, { text: fix, author: bob });
  assert.equal(other.ok, false);
  assert.match(other.errors[0].message, /Only the author/);
  const mine = importCsv(ctx, { text: fix, author: ann });
  assert.equal(mine.ok, true);
  const next = reviewNext(ctx, bob).item;
  assert.equal(next.id, id);
  assert.equal(next.body.options[2], 'fn()');
  assert.equal(next.history[0].note, 'Option c is also true.');
  assert.ok(importCsv(ctx, { text: csv([row({ id: 'made-up' })]), author: ann }).errors[0].message.match(/No question has this id/));
});

test('expiry: live questions past their review-by date become overdue, leave the exam pool even before the job runs, and can be re-reviewed', () => {
  const { ctx, clock } = setup();
  const id = seedOne(ctx, ann, { bank: 'exam' });
  decide(ctx, { itemId: id, reviewer: bob, decision: 'approve', note: 'Good.' });
  assert.equal(examPool(ctx, 'python-basics').length, 1);
  assert.equal(expireOverdue(ctx), 0);
  clock.t += (REVIEW_DAYS.exam + 1) * DAY;
  assert.equal(examPool(ctx, 'python-basics').length, 0, 'the pool checks the date itself');
  assert.equal(ctx.db.prepare('SELECT state FROM items WHERE id = ?').get(id).state, 'live', 'job has not run');
  assert.equal(expireOverdue(ctx), 1);
  assert.equal(expireOverdue(ctx), 0, 'running it again does nothing');
  assert.equal(ctx.db.prepare('SELECT state FROM items WHERE id = ?').get(id).state, 'overdue');
  const audit = ctx.db.prepare("SELECT * FROM audit_log WHERE action = 'items.expire'").all();
  assert.equal(audit.length, 1);
  assert.deepEqual(JSON.parse(audit[0].detail).ids, [id]);
  // Overdue is in the review queue, and approving puts it back in the pool with a new date.
  assert.equal(reviewNext(ctx, bob).item.state, 'overdue');
  const r = decide(ctx, { itemId: id, reviewer: bob, decision: 'approve', note: 'Rechecked.' });
  assert.equal(r.reviewBy, clock.t + REVIEW_DAYS.exam * DAY);
  assert.equal(examPool(ctx, 'python-basics').length, 1);
});

test('reported: out of every pool at once, first in the queue, back with a decision', () => {
  const { ctx } = setup();
  const p = seedOne(ctx, ann, { stem: 'Practice one?' });
  const e = seedOne(ctx, ann, { stem: 'Exam one?', bank: 'exam' });
  decide(ctx, { itemId: p, reviewer: bob, decision: 'approve', note: 'Checked.' });
  decide(ctx, { itemId: e, reviewer: bob, decision: 'approve', note: 'Checked.' });
  seedOne(ctx, ann, { stem: 'Still waiting?' });
  assert.equal(markReported(ctx, p), true);
  assert.equal(markReported(ctx, p), false, 'only a live question can be reported');
  assert.equal(practicePack(ctx, 'python-basics').items.length, 0);
  assert.equal(reviewNext(ctx, bob).item.id, p, 'reported questions come first');
  decide(ctx, { itemId: p, reviewer: bob, decision: 'retire', note: 'Was wrong.' });
});

test('every staff action writes an audit row with ids only', () => {
  const { ctx } = setup();
  const id = seedOne(ctx, ann);
  decide(ctx, { itemId: id, reviewer: bob, decision: 'approve', note: 'Private note about someone@example.com' });
  const rows = ctx.db.prepare('SELECT action, actor_id, subject_type, detail FROM audit_log ORDER BY seq').all();
  assert.deepEqual(rows.map((r) => r.action), ['items.import', 'review.approve']);
  assert.ok(rows.every((r) => !r.detail.includes('@') && !r.detail.includes('Private')), 'no note text and no email in the audit log');
});

test('the 4-times report counts only live, in-date exam questions and says what is short', () => {
  const { ctx, clock } = setup();
  let r = contentReport(ctx);
  const py = () => r.skills.find((s) => s.skillId === 'python-basics');
  assert.equal(py().need, 40);
  assert.equal(py().floor, 30);
  assert.equal(py().status, 'short');
  assert.equal(r.ready, false);
  // Add 30 exam questions: at the floor, not yet at 4 times.
  const rows = Array.from({ length: 30 }, (_, i) => row({ bank: 'exam', stem: `Exam question ${i} on python?` }));
  importCsv(ctx, { text: csv(rows), author: ann });
  assert.equal(contentReport(ctx).skills.find((s) => s.skillId === 'python-basics').proposedExam, 30);
  for (const { id } of ctx.db.prepare('SELECT id FROM items').all()) decide(ctx, { itemId: id, reviewer: bob, decision: 'approve', note: 'Checked.' });
  r = contentReport(ctx);
  assert.equal(py().liveExam, 30);
  assert.equal(py().status, 'floor');
  assert.equal(py().shortBy, 10);
  clock.t += 400 * DAY;
  assert.equal(contentReport(ctx).skills.find((s) => s.skillId === 'python-basics').liveExam, 0, 'out-of-date questions do not count');
});

test('lists page properly and filter', () => {
  const { ctx, clock } = setup();
  for (let i = 0; i < 7; i++) { clock.t += 1; importCsv(ctx, { text: csv([row({ stem: `Listed ${i}?`, skill: i % 2 ? 'sql-basics' : 'python-basics' })]), author: ann }); }
  const seen = [];
  let cursor;
  do { const p = listItems(ctx, { limit: 3, cursor }); seen.push(...p.items.map((i) => i.id)); cursor = p.next; } while (cursor);
  assert.equal(new Set(seen).size, 7);
  assert.equal(listItems(ctx, { skillId: 'sql-basics' }).items.length, 3);
  assert.throws(() => listItems(ctx, { cursor: 'not-a-cursor' }), (e) => e.code === 'bad_cursor');
});

// ---- Fuzz ------------------------------------------------------------------------------------------------------------
test('import fuzz: mutated and garbage sheets give row errors or a clean import, never a crash or a half save', () => {
  const rnd = mulberry32(2026);
  const seed = readFileSync(seedPath('data-analyst.csv'), 'utf8');
  const alphabet = ',"\n\r\t ;={}()[]\'\\abcz019';
  const t0 = Date.now();
  let accepted = 0;
  let rejected = 0;
  for (let i = 0; i < 400; i++) {
    const { ctx } = setup();
    let text = seed;
    for (let m = 1 + Math.floor(rnd() * 6); m > 0; m--) {
      const at = Math.floor(rnd() * text.length);
      const op = Math.floor(rnd() * 3);
      const ch = alphabet[Math.floor(rnd() * alphabet.length)];
      text = op === 0 ? text.slice(0, at) + text.slice(at + 1 + Math.floor(rnd() * 5)) : op === 1 ? text.slice(0, at) + ch + text.slice(at) : text.slice(0, at) + ch + text.slice(at + 1);
    }
    if (i % 10 === 0) text = Array.from({ length: Math.floor(rnd() * 200) }, () => alphabet[Math.floor(rnd() * alphabet.length)]).join('');
    let res;
    try { res = importCsv(ctx, { text, author: ann }); } catch (e) { assert.ok(e instanceof HttpError && e.status === 400, `${e}`); rejected++; assert.equal(ctx.db.prepare('SELECT COUNT(*) AS n FROM items').get().n, 0); continue; }
    const n = ctx.db.prepare('SELECT COUNT(*) AS n FROM items').get().n;
    if (res.ok) { accepted++; assert.equal(n, res.imported); } else { rejected++; assert.equal(n, 0, 'a refused sheet saves nothing'); assert.ok(res.errors.length > 0 && res.errors.every((e) => Number.isInteger(e.row) && typeof e.message === 'string')); }
  }
  assert.ok(accepted > 0 && rejected > 0, `both outcomes seen (${accepted}/${rejected})`);
  assert.ok(Date.now() - t0 < 20_000);
});
