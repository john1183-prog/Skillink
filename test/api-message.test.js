import test from 'node:test';
import assert from 'node:assert/strict';
import { apiMessage } from '../web/js/core/api.js';

test('API message selection keeps offline wording and server errors, with a screen fallback', () => {
  assert.equal(apiMessage({ status: 0, data: null }, 'Offline wording.', 'Fallback.'), 'Offline wording.');
  assert.equal(apiMessage({ status: 400, data: { error: { message: 'Server wording.' } } }, 'Offline wording.', 'Fallback.'), 'Server wording.');
  assert.equal(apiMessage({ status: 500, data: null }, 'Offline wording.', 'Fallback.'), 'Fallback.');
  assert.equal(apiMessage({ status: 500, data: { error: { message: '' } } }, 'Offline wording.', 'Fallback.'), 'Fallback.');
});
