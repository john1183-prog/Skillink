import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { nextStep } from '../web/js/shared/practice.js';

const read = (f) => readFileSync(new URL('../web/js/' + f, import.meta.url), 'utf8');
const SCREENS = ['features/exam-gate.js', 'features/exam-run.js', 'features/exam-result.js', 'core/exam-store.js', 'shared/exam.js'];

test('the exam screens never block copying, pasting, selecting, the context menu or leaving the screen (E53)', () => {
  for (const f of SCREENS) {
    const src = read(f);
    assert.ok(!/preventDefault|stopPropagation|user-select|oncontextmenu|oncopy|onpaste|'contextmenu'|'copy'|'paste'|requestFullscreen|beforeunload/.test(src), `${f} blocks something`);
  }
  assert.ok(!/user-select/.test(readFileSync(new URL('../web/css/app.css', import.meta.url), 'utf8')), 'no style turns selection off');
});

test('the exam on a phone is kept under a key that signing out wipes, and the client never names an answer key', () => {
  const store = read('core/exam-store.js');
  assert.ok(/'p:x:open'/.test(store) && /`p:x:\$\{id\}`/.test(store), 'exam keys start with p:');
  assert.ok(/startsWith\('p:'\)/.test(read('core/progress.js')), 'wipeLocal removes every p: key');
  for (const f of SCREENS) assert.ok(!/answerKey|answer_key|explanation|\.correct\b|isCorrect/.test(read(f)), `${f} grades or names a key: exams are graded by the server`);
});

test('exam screens build the page with h() and never write markup from data', () => {
  for (const f of SCREENS) assert.ok(!/innerHTML|outerHTML|insertAdjacentHTML|document\.write|eval\(|new Function/.test(read(f)), f);
});

test('an exam in progress comes first on Home and carries its attempt', () => {
  assert.deepEqual(nextStep({ exam: { skillId: 's', attemptId: 'a1' }, practice: { skillId: 'p' } }), { kind: 'exam', skillId: 's', attemptId: 'a1' });
  assert.equal(nextStep({ practice: { skillId: 'p' } }).kind, 'practice');
});
