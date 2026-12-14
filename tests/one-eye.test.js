// Accessibility: someone with one eye picks it, and that eye alone drives both of the avatar's eyes.
// Also "Detect my blinks" off: the avatar's eyes stay open whatever the face does.
const { test } = require('node:test');
const assert = require('node:assert');

const RAW = (t, extra = {}) => ({ yaw: 0, pitch: 0, roll: 0, x: 0, y: 0, z: 0, blinkL: 0.05, blinkR: 0.05, jaw: 0, gaze: 0, gazeY: 0, t, ...extra });

async function run(settingsFn, frames) {
  const { PoseFilter } = await import('../src/tracking.js');
  const { DEFAULTS } = await import('../src/settings.js');
  const s = DEFAULTS(); s.tracking.mirror = false; settingsFn(s);
  const f = new PoseFilter();
  let now = 0, seq = 0, p;
  for (const extra of frames) { now += 1000 / 30; p = f.update(RAW(now, extra), s, 1 / 30, now, ++seq); }
  return p;
}
const many = (n, extra) => Array.from({ length: n }, () => extra);

test('eyeValues copies the chosen eye onto both and leaves two-eye values alone', async () => {
  const { eyeValues } = await import('../src/tracking.js');
  const v = { blinkL: 0.9, blinkR: 0.1, gaze: 0.2, gazeL: 0.5, gazeR: -0.1, gazeY: 0.3, gazeYL: 0.6, gazeYR: 0 };
  assert.deepStrictEqual(eyeValues(v, ''), v);
  const L = eyeValues(v, 'left');
  assert.strictEqual(L.blinkL, 0.9); assert.strictEqual(L.blinkR, 0.9); assert.strictEqual(L.gaze, 0.5); assert.strictEqual(L.gazeY, 0.6);
  const R = eyeValues(v, 'right');
  assert.strictEqual(R.blinkL, 0.1); assert.strictEqual(R.blinkR, 0.1); assert.strictEqual(R.gaze, -0.1);
  // A calibration from before one-eye tracking has no per-eye gaze: fall back to both eyes.
  assert.strictEqual(eyeValues({ blinkL: 0, blinkR: 0, gaze: 0.2, gazeY: 0 }, 'left').gaze, 0.2);
});

test('with one eye chosen, the other side of the face never closes the avatar\'s eyes', async () => {
  // The right side reads as shut (as it would for someone without that eye); the left is open.
  const shutRight = { blinkR: 0.95 };
  const both = await run(() => {}, many(20, shutRight));
  assert.ok(both.blinkL || both.blinkR, 'two-eye tracking sees the closed eye');
  const left = await run((s) => { s.accessibility.oneEye = 'left'; }, many(20, shutRight));
  assert.ok(!left.blinkL && !left.blinkR, 'left eye only: open');
  const leftBlink = await run((s) => { s.accessibility.oneEye = 'left'; s.tracking.winks = true; }, many(20, { blinkL: 0.95, blinkR: 0.05 }));
  assert.ok(leftBlink.blinkL && leftBlink.blinkR, 'left eye blinks: both avatar eyes close');
});

test('"Detect my blinks" off keeps the eyes and lids open', async () => {
  const p = await run((s) => { s.tracking.detectBlinks = false; }, many(20, { blinkL: 0.95, blinkR: 0.95 }));
  assert.ok(!p.blinkL && !p.blinkR);
  assert.strictEqual(p.lidL, 0); assert.strictEqual(p.lidR, 0);
});
