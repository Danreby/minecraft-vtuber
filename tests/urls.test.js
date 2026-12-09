const { test } = require('node:test');
const assert = require('node:assert');
const { sameOrigin } = require('../electron/urls.js');

const ORIGIN = 'http://localhost:8417';

test('accepts pages of the app itself', () => {
  assert.strictEqual(sameOrigin('http://localhost:8417/', ORIGIN), true);
  assert.strictEqual(sameOrigin('http://localhost:8417/overlay?x=1', ORIGIN), true);
});

test('rejects look-alike hosts and ports', () => {
  assert.strictEqual(sameOrigin('http://localhost:8417.evil.com/', ORIGIN), false);
  assert.strictEqual(sameOrigin('http://localhost:84170/', ORIGIN), false);
  assert.strictEqual(sameOrigin('https://localhost:8417/', ORIGIN), false);
  assert.strictEqual(sameOrigin('not a url', ORIGIN), false);
});
