const { test } = require('node:test');
const assert = require('node:assert');

const load = () => import('../src/blink.js');
const run = (d, scores, opts) => scores.map((s) => d.update(s, opts));

test('hysteresis: closes above the threshold, reopens only 0.12 below it', async () => {
  const { BlinkDetector } = await load();
  const d = new BlinkDetector();
  assert.deepStrictEqual(run(d, [0.3, 0.5, 0.4, 0.34, 0.32], { threshold: 0.45, base: 0, pitchDelta: 0 }),
    [false, true, true, true, false]);
});

test('calibrated open-eye base shifts the threshold', async () => {
  const { BlinkDetector } = await load();
  const opts = { threshold: 0.45, base: 0.3, pitchDelta: 0 };   // th = 0.3 + 0.7*0.45 = 0.615
  assert.strictEqual(new BlinkDetector().update(0.6, opts), false);
  assert.strictEqual(new BlinkDetector().update(0.62, opts), true);
});

test('looking down raises the threshold', async () => {
  const { BlinkDetector } = await load();
  // th = 0.45 + 0.2*0.6 = 0.57
  assert.strictEqual(new BlinkDetector().update(0.5, { threshold: 0.45, base: 0, pitchDelta: -0.2 }), false);
  assert.strictEqual(new BlinkDetector().update(0.58, { threshold: 0.45, base: 0, pitchDelta: -0.2 }), true);
});

test('looking up does not lower the threshold', async () => {
  const { BlinkDetector } = await load();
  assert.strictEqual(new BlinkDetector().update(0.44, { threshold: 0.45, base: 0, pitchDelta: 0.3 }), false);
});

test('threshold is capped at 0.95', async () => {
  const { effectiveThreshold } = await load();
  assert.strictEqual(effectiveThreshold({ threshold: 0.9, base: 0.6, pitchDelta: -1 }), 0.95);
});

test('reset reopens the eye', async () => {
  const { BlinkDetector } = await load();
  const d = new BlinkDetector();
  d.update(0.9, { threshold: 0.45, base: 0, pitchDelta: 0 });
  d.reset();
  assert.strictEqual(d.update(0.4, { threshold: 0.45, base: 0, pitchDelta: 0 }), false);
});
