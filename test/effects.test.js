import test from 'node:test';
import assert from 'node:assert/strict';
import { resolveEffects } from '../web/js/core/effects.js';

test('an explicit choice always wins', () => {
  assert.equal(resolveEffects('full', { deviceMemory: 1 }), 'full');
  assert.equal(resolveEffects('reduced', { deviceMemory: 8 }), 'reduced');
});

test('auto reduces effects on low memory, data saver, or reduced transparency', () => {
  assert.equal(resolveEffects('auto', { deviceMemory: 2 }), 'reduced');
  assert.equal(resolveEffects('auto', { saveData: true }), 'reduced');
  assert.equal(resolveEffects('auto', { reducedTransparency: true }), 'reduced');
});

test('auto keeps glass otherwise', () => {
  assert.equal(resolveEffects('auto', { deviceMemory: 4 }), 'full');
  assert.equal(resolveEffects('auto', {}), 'full');
});
