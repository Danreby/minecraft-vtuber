const { test } = require('node:test');
const assert = require('node:assert');
const { sameOrigin, isOutputWindow, isOverlay } = require('../electron/urls.js');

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

test('only links to the app\'s overlay are copied', () => {
  assert.strictEqual(isOverlay('http://localhost:8417/overlay?cam=head&turn=left', ORIGIN), true);
  assert.strictEqual(isOverlay('http://localhost:8417/', ORIGIN), false);
  assert.strictEqual(isOverlay('http://evil.com/overlay', ORIGIN), false);
  assert.strictEqual(isOverlay(undefined, ORIGIN), false);
});

test('only the app\'s own green overlay opens as the output window', () => {
  assert.strictEqual(isOutputWindow('http://localhost:8417/overlay?green', ORIGIN), true);
  assert.strictEqual(isOutputWindow('http://localhost:8417/overlay', ORIGIN), false);
  assert.strictEqual(isOutputWindow('http://localhost:8417/?green', ORIGIN), false);
  assert.strictEqual(isOutputWindow('http://evil.com/overlay?green', ORIGIN), false);
  assert.strictEqual(isOutputWindow('not a url', ORIGIN), false);
});
