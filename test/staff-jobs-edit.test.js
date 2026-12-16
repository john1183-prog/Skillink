import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const jobs = readFileSync(new URL('../web/js/features/staff-jobs.js', import.meta.url), 'utf8');

test('staff job cards can patch live listing details and expiry', () => {
  assert.match(jobs, /method: 'PATCH'/);
  assert.match(jobs, /expiresAt/);
  assert.match(jobs, /Change the last day/);
  assert.match(jobs, /Edit details/);
  assert.match(jobs, /Nothing changed\./);
  assert.match(jobs, /reportValidity\(\)/);
  assert.match(jobs, /\.\.\.\(j\.live \? \[actions\] : \[\]\)/);
});

test('job edit controls render user text without HTML parsing', () => {
  assert.doesNotMatch(jobs, /innerHTML|insertAdjacentHTML|outerHTML/);
  assert.match(jobs, /role: 'alert'/);
  assert.match(jobs, /setSaving\(true\)/);
});
