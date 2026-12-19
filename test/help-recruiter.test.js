import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const help = readFileSync(new URL('../web/js/features/help.js', import.meta.url), 'utf8');

test('recruiters get plain-language Help for the current recruiter journey', () => {
  assert.match(help, /store\.get\(\)\.user\?\.role === 'recruiter'/);
  for (const topic of [
    'After you join',
    'Why we ask for a CAC number',
    'Check a passport',
    'What a badge proves',
    'Your data',
    'Contact us',
  ]) assert.ok(help.includes(topic), `missing recruiter Help topic: ${topic}`);
  assert.match(help, /suspended it/);
  assert.match(help, /12 months/);
  assert.match(help, /Nobody watched them take it/);
  assert.match(help, /company name, website and CAC number are fixed/);
  assert.match(help, /mailto:skillink01@gmail\.com/);
});

test('student Help wording remains available and recruiter Help uses safe DOM text', () => {
  for (const topic of ['Signing in', 'Passwords', 'No signal', 'A result on hold', 'Recruiters']) {
    assert.ok(help.includes(topic), `missing existing student Help topic: ${topic}`);
  }
  assert.match(help, /how a badge is checked/);
  assert.match(help, /Back to Home/);
  assert.doesNotMatch(help, /innerHTML|insertAdjacentHTML|outerHTML/);
});
