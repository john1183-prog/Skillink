// Schemas and the validator for skills, careers and questions (E39). Everything here is pure: text in, a clean
// record or a list of plain-words problems out. Every problem names the field and says what to do next.
import { createHash } from 'node:crypto';
import { GraphError, buildIndex } from '../../web/js/shared/graph.js';
import { ExprError, instantiate, parse, stepsOf } from '../../web/js/shared/expr.js';
import { CompassError, validateCompass } from '../../web/js/shared/compass.js';

export const KINDS = ['mcq', 'calc', 'predict', 'spot_bug', 'order'];
export const BANKS = ['practice', 'exam'];
export const COLUMNS = ['id', 'skill', 'kind', 'bank', 'difficulty', 'stem', 'code', 'a', 'b', 'c', 'd', 'e', 'f', 'answer', 'params', 'formula', 'wrong', 'unit', 'decimals', 'explanation', 'source', 'ai'];
export const REQUIRED_COLUMNS = ['skill', 'kind', 'bank', 'stem', 'explanation', 'source'];
export const LIMITS = { stem: 600, code: 1200, option: 200, line: 200, explanation: 800, source: 200, unit: 12 };
const SLUG = /^[a-z][a-z0-9-]{1,40}$/;
const RESERVED = new Set(['pi', 'sqrt', 'abs', 'floor', 'ceil', 'ln', 'log10', 'exp', 'pow', 'min', 'max', 'round']);

export class ContentError extends Error {
  constructor(problems) { super(`content_invalid: ${problems.join('; ')}`); this.name = 'ContentError'; this.problems = problems; }
}

// ---- Skills and careers (files in the repo) --------------------------------------------------------------------
export function validateContent({ skills, careers, compass }) {
  const problems = [];
  if (!Array.isArray(skills) || !skills.length) throw new ContentError(['skills.json must list at least one skill.']);
  const text = (v, min, max) => typeof v === 'string' && v.trim() === v && v.length >= min && v.length <= max;
  for (const s of skills) {
    if (!SLUG.test(String(s?.id))) problems.push(`Skill id ${JSON.stringify(s?.id)} must be lowercase letters, digits and hyphens.`);
    if (!text(s?.name, 2, 60)) problems.push(`Skill ${s?.id}: name must be 2 to 60 characters.`);
    if (!text(s?.summary, 10, 200)) problems.push(`Skill ${s?.id}: summary must be 10 to 200 characters.`);
    if (s?.learn !== undefined && !(typeof s.learn?.url === 'string' && /^https:\/\/[^\s"'<>]{4,190}$/.test(s.learn.url) && text(s.learn.label, 3, 60) && /^\d{4}-\d{2}-\d{2}$/.test(String(s.learn.reviewBy)))) problems.push(`Skill ${s?.id}: learn needs an https url, a label of 3 to 60 characters and a reviewBy date like 2027-06-30.`);
    if (s?.paper !== undefined && !(Number.isInteger(s.paper) && s.paper >= 5 && s.paper <= 40)) problems.push(`Skill ${s?.id}: paper must be a whole number from 5 to 40 (questions in one exam).`);
  }
  let index = null;
  try { index = buildIndex(skills.map((s) => ({ id: s.id, importance: s.importance, prereqs: s.prereqs }))); } catch (e) {
    if (!(e instanceof GraphError)) throw e;
    problems.push(`Skill graph: ${e.code}${e.id ? ` (${e.id})` : ''}${e.path ? `, path ${e.path.join(' > ')}` : ''}.`);
  }
  const seenCareer = new Set();
  for (const c of Array.isArray(careers) ? careers : []) {
    if (!SLUG.test(String(c?.id))) problems.push(`Career id ${JSON.stringify(c?.id)} must be lowercase letters, digits and hyphens.`);
    if (seenCareer.has(c?.id)) problems.push(`Career ${c.id} is listed twice.`);
    seenCareer.add(c?.id);
    if (!text(c?.name, 2, 60)) problems.push(`Career ${c?.id}: name must be 2 to 60 characters.`);
    if (!text(c?.summary, 10, 200)) problems.push(`Career ${c?.id}: summary must be 10 to 200 characters.`);
    if (c?.work !== undefined && !(Array.isArray(c.work) && c.work.length === 3 && c.work.every((l) => text(l, 10, 120)))) problems.push(`Career ${c?.id}: work must be three lines of 10 to 120 characters.`);
    const req = c?.required, pref = c?.preferred ?? [];
    if (!Array.isArray(req) || !req.length) problems.push(`Career ${c?.id}: list at least one required skill.`);
    if (!Array.isArray(pref)) problems.push(`Career ${c?.id}: preferred must be a list.`);
    for (const id of [...(Array.isArray(req) ? req : []), ...(Array.isArray(pref) ? pref : [])]) if (index && !index.byId.has(id)) problems.push(`Career ${c?.id}: skill "${id}" is not in skills.json.`);
    if (Array.isArray(req) && new Set(req).size !== req.length) problems.push(`Career ${c?.id}: a required skill is listed twice.`);
    if (Array.isArray(req) && Array.isArray(pref) && pref.some((p) => req.includes(p))) problems.push(`Career ${c?.id}: a skill cannot be both required and preferred.`);
  }
  // The Compass must rank exactly the careers that exist: one it forgot would sink to the bottom for ever.
  try {
    validateCompass(compass);
    const known = Object.keys(compass.careers).sort().join();
    if (known !== (careers ?? []).map((c) => c.id).sort().join()) problems.push('The Compass table must list exactly the careers in careers.json.');
  } catch (e) {
    if (!(e instanceof CompassError)) throw e;
    problems.push(`Compass table: ${e.code}.`);
  }
  if (problems.length) throw new ContentError(problems);
  return { skills: skills.map((s) => ({ paper: 10, ...s })), careers: careers ?? [], compass, index };
}

// ---- Questions ----------------------------------------------------------------------------------------------------
export const normalise = (s) => String(s).toLowerCase().replace(/\s+/g, ' ').trim();
export const stemHash = (stem, code = '') => createHash('sha256').update(`${normalise(stem)}\n${normalise(code)}`).digest('hex');

// A shuffle that is the same every time for the same lines, and never the right order, so a stored order item does
// not give away its answer. (A phone may shuffle again for each attempt.)
export function scramble(lines) {
  const seed = createHash('sha256').update(lines.join('\n')).digest();
  const idx = lines.map((_, i) => i);
  for (let round = 0; round < 8; round++) {
    for (let i = idx.length - 1; i > 0; i--) { const j = seed[(i + round * 5) % seed.length] % (i + 1); [idx[i], idx[j]] = [idx[j], idx[i]]; }
    if (idx.some((v, i) => v !== i)) break;
    idx.push(idx.shift());
  }
  return idx; // idx[k] = which correct line sits at shown position k
}

const PARAM = /^([A-Za-z_][A-Za-z0-9_]*)=(-?\d+(?:\.\d+)?)\.\.(-?\d+(?:\.\d+)?)\/(\d+(?:\.\d+)?)$/;
function parseParams(text, fail) {
  const params = {};
  const parts = text.split(';').map((s) => s.trim()).filter(Boolean);
  if (!parts.length) { fail('params', 'Say which numbers change, like R=2..10/2; V=6..24/6 (smallest..largest/step).'); return null; }
  if (parts.length > 6) { fail('params', 'Use at most 6 changing numbers.'); return null; }
  for (const part of parts) {
    const m = PARAM.exec(part);
    if (!m) { fail('params', `"${part}" is not in the form NAME=smallest..largest/step, for example R=2..10/2.`); return null; }
    const [, name, min, max, step] = m;
    if (RESERVED.has(name)) { fail('params', `"${name}" is a reserved word. Pick another name.`); return null; }
    if (params[name]) { fail('params', `"${name}" is listed twice.`); return null; }
    const p = { min: Number(min), max: Number(max), step: Number(step) };
    if (!(p.step > 0) || p.min > p.max) { fail('params', `${name}: the step must be above 0 and the smallest must not be above the largest.`); return null; }
    if (stepsOf(p) > 1000) { fail('params', `${name}: more than 1000 possible values. Use a bigger step.`); return null; }
    params[name] = p;
  }
  return params;
}

const cornerSeeds = (params) => {
  const names = Object.keys(params).sort();
  const out = [];
  for (let m = 0; m < 1 << names.length; m++) out.push(Object.fromEntries(names.map((n, i) => [n, m & (1 << i) ? params[n].max : params[n].min])));
  return out;
};

// row: an object keyed by column name (all strings, already trimmed). Returns { item } or { errors: [{ field, message }] }.
export function validateRow(row, { skillIds }) {
  const errors = [];
  const fail = (field, message) => errors.push({ field, message });
  const v = (k) => (row[k] ?? '').trim();
  const kind = v('kind').toLowerCase();
  const bank = v('bank').toLowerCase();
  const skill = v('skill');
  if (!skillIds.has(skill)) fail('skill', skill ? `"${skill}" is not a skill. Use one of: ${[...skillIds].join(', ')}.` : 'Choose a skill.');
  if (!KINDS.includes(kind)) fail('kind', `Kind must be one of: ${KINDS.join(', ')}.`);
  if (!BANKS.includes(bank)) fail('bank', 'Bank must be practice or exam. Practice questions are public on the phone, with answers. Exam questions stay on the server.');
  let difficulty = 2;
  if (v('difficulty')) { difficulty = Number(v('difficulty')); if (![1, 2, 3].includes(difficulty)) fail('difficulty', 'Difficulty is 1 (easy), 2 or 3 (hard). Leave it blank for 2.'); }
  const ai = v('ai').toLowerCase();
  if (ai && !['yes', 'no'].includes(ai)) fail('ai', 'Write yes if an AI tool drafted this question, otherwise no or leave it blank.');
  const stem = v('stem'), code = v('code'), explanation = v('explanation'), source = v('source');
  if (!stem) fail('stem', 'Write the question.');
  if (stem.length > LIMITS.stem) fail('stem', `The question is over ${LIMITS.stem} characters. Shorten it.`);
  if (code.length > LIMITS.code) fail('code', `The code is over ${LIMITS.code} characters. Shorten it.`);
  if (!explanation) fail('explanation', 'Add a short explanation of why the answer is right. Learners see it after they answer.');
  if (explanation.length > LIMITS.explanation) fail('explanation', `The explanation is over ${LIMITS.explanation} characters. Shorten it.`);
  if (source.length < 3) fail('source', 'Say where this comes from (a book, page or "original, <your name>").');
  if (source.length > LIMITS.source) fail('source', `The source is over ${LIMITS.source} characters. Shorten it.`);
  if (/^https?:/i.test(source)) { try { if (new URL(source).protocol !== 'https:') throw new Error(); } catch { fail('source', 'A web source must be a full https:// link.'); } }
  if (errors.some((e) => e.field === 'kind')) return { errors };

  // Which columns each kind uses; anything else filled in is an error, so a misplaced cell is never silently dropped.
  const USES = {
    mcq: ['a', 'b', 'c', 'd', 'answer', 'code'], predict: ['a', 'b', 'c', 'd', 'answer', 'code'], spot_bug: ['a', 'b', 'c', 'd', 'answer', 'code'],
    order: ['a', 'b', 'c', 'd', 'e', 'f'], calc: ['params', 'formula', 'wrong', 'unit', 'decimals'],
  }[kind];
  for (const col of ['code', 'a', 'b', 'c', 'd', 'e', 'f', 'answer', 'params', 'formula', 'wrong', 'unit', 'decimals']) {
    if (!USES.includes(col) && v(col)) fail(col, `A ${kind} question does not use "${col}". Clear this cell.`);
  }
  let body = { stem };
  let answerKey = {};
  if (kind === 'mcq' || kind === 'predict' || kind === 'spot_bug') {
    if ((kind === 'predict' || kind === 'spot_bug') && !code) fail('code', `A ${kind === 'predict' ? 'predict-the-output' : 'spot-the-bug'} question needs the code in the "code" column.`);
    const options = ['a', 'b', 'c', 'd'].map(v);
    options.forEach((o, i) => { if (!o) fail('abcd'[i], 'All four options are needed.'); else if (o.length > LIMITS.option) fail('abcd'[i], `Option is over ${LIMITS.option} characters. Shorten it.`); });
    if (options.every(Boolean) && new Set(options.map(normalise)).size !== 4) fail('a', 'Two options are the same. Every option must be different.');
    const answer = v('answer').toLowerCase();
    if (!/^[abcd]$/.test(answer)) fail('answer', 'Answer must be the letter of the right option: a, b, c or d.');
    body = { stem, ...(code ? { code } : {}), options };
    answerKey = { correct: 'abcd'.indexOf(answer) };
  } else if (kind === 'order') {
    const lines = ['a', 'b', 'c', 'd', 'e', 'f'].map(v);
    const n = lines.findIndex((l) => !l);
    const used = n === -1 ? 6 : n;
    if (lines.slice(used).some(Boolean)) fail('a', 'Fill the lines in a row (a, b, c...) with no gaps.');
    if (used < 3) fail('a', 'An order question needs 3 to 6 lines, written in the right order, one per column from a.');
    const right = lines.slice(0, used);
    if (right.some((l) => l.length > LIMITS.line)) fail('a', `A line is over ${LIMITS.line} characters. Shorten it.`);
    if (new Set(right.map(normalise)).size !== right.length) fail('a', 'Two lines are the same. Every line must be different.');
    if (used >= 3 && !errors.some((e) => ['a'].includes(e.field))) {
      const shown = scramble(right);
      body = { stem, lines: shown.map((k) => right[k]) };
      answerKey = { order: right.map((_, k) => shown.indexOf(k)) };
    }
  } else if (kind === 'calc') {
    const params = v('params') ? parseParams(v('params'), fail) : (fail('params', 'Say which numbers change, like R=2..10/2; V=6..24/6 (smallest..largest/step).'), null);
    const formula = v('formula');
    const wrong = v('wrong').split(';').map((s) => s.trim()).filter(Boolean);
    const unit = v('unit');
    let decimals = 2;
    if (v('decimals')) { decimals = Number(v('decimals')); if (!Number.isInteger(decimals) || decimals < 0 || decimals > 6) fail('decimals', 'Decimals is a whole number from 0 to 6.'); }
    if (unit.length > LIMITS.unit) fail('unit', `The unit is over ${LIMITS.unit} characters.`);
    if (!formula) fail('formula', 'Write the formula for the right answer, like V / R.');
    if (wrong.length !== 3) fail('wrong', 'Give exactly 3 wrong formulas, separated by semicolons, like V * R; R / V; V + R.');
    if (params && formula && wrong.length === 3 && !errors.some((e) => ['decimals', 'unit'].includes(e.field))) {
      const names = new Set(Object.keys(params));
      const used = new Set([...stem.matchAll(/\{([A-Za-z_][A-Za-z0-9_]*)\}/g)].map((m) => m[1]));
      const inFormulas = new Set();
      let bad = false;
      for (const [field, f] of [['formula', formula], ['wrong', null]]) {
        for (const text of f === null ? wrong : [formula]) {
          try {
            const { names: used2 } = parse(text);
            for (const n of used2) { if (!names.has(n)) { fail(field, `The formula "${text}" uses "${n}", which is not one of the changing numbers (${[...names].join(', ')}).`); bad = true; } inFormulas.add(n); }
          } catch (e) { if (!(e instanceof ExprError)) throw e; fail(field, `Formula "${text}": ${e.message}`); bad = true; }
        }
      }
      for (const n of used) if (!names.has(n)) { fail('stem', `The question has {${n}} but there is no changing number called ${n}.`); bad = true; }
      for (const n of names) if (!used.has(n) && !inFormulas.has(n)) { fail('params', `${n} is never used. Remove it or use it in the question or a formula.`); bad = true; }
      if (!bad && !used.size) { fail('stem', 'Put at least one changing number in the question, in curly brackets, like {R}.'); bad = true; }
      if (!bad) {
        const t = { stem, params, formula, wrong, unit, decimals };
        const samples = [...cornerSeeds(params)];
        for (let s = 0; s < 60 && !bad; s++) {
          try { const q = instantiate(t, s); if (new Set(q.options).size !== 4) { const vals = Object.entries(q.values).map(([k, x]) => `${k}=${x}`).join(', '); fail('wrong', `With ${vals} two answers come out the same. Change a wrong formula, the ranges or the decimals so the four answers always differ.`); bad = true; } }
          catch (e) { if (!(e instanceof ExprError)) throw e; fail('formula', `${e.message} Narrow the ranges so no value breaks it.`); bad = true; }
        }
        for (const vals of samples) {
          if (bad) break;
          try {
            const answers = [formula, ...wrong].map((f) => { const n = evaluateAt(f, vals); return Number(n.toFixed(decimals)); });
            if (new Set(answers).size !== 4) { fail('wrong', `With ${Object.entries(vals).map(([k, x]) => `${k}=${x}`).join(', ')} two answers come out the same. Change a wrong formula, the ranges or the decimals so the four answers always differ.`); bad = true; }
          } catch (e) { if (!(e instanceof ExprError)) throw e; fail('formula', `${e.message} (at ${Object.entries(vals).map(([k, x]) => `${k}=${x}`).join(', ')}). Narrow the ranges so no value breaks it.`); bad = true; }
        }
      }
      if (!bad) {
        body = { stem, params, ...(unit ? { unit } : {}), decimals };
        answerKey = { formula, wrong };
      }
    }
  }
  if (errors.length) return { errors };
  return {
    item: {
      skill_id: skill, kind, bank, difficulty, body, answer_key: answerKey, explanation, sources: [source],
      ai_assisted: ai === 'yes' ? 1 : 0, stem_hash: stemHash(stem, code),
    },
  };
}

import { evaluate } from '../../web/js/shared/expr.js';
function evaluateAt(text, vals) { return evaluate(parse(text), vals); }
