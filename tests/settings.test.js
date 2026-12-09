const { test } = require('node:test');
const assert = require('node:assert');

test('old saved settings keep their values and gain the new fields', async () => {
  const { mergeImported } = await import('../src/settings.js');
  const s = mergeImported({ tracking: { smoothing: 0.3 } });
  assert.strictEqual(s.tracking.smoothing, 0.3);
  assert.strictEqual(s.tracking.stability, 0.6);
  assert.strictEqual(s.tracking.response, 0.5);
  assert.deepStrictEqual(s.tracking.blinkBase, { L: 0, R: 0 });
  assert.strictEqual(s.arms.stability, 0.7);
  assert.strictEqual(s.arms.response, 0.3);
});

test('an empty settings file loads', async () => {
  const { mergeImported } = await import('../src/settings.js');
  assert.doesNotThrow(() => mergeImported({}));
});
