// A hand in front of the face makes the face tracker guess: the head twists, eyes and mouth twitch.
// The body tracker still sees where the hand is, so the avatar holds the head while it covers the face.
const { test } = require('node:test');
const assert = require('node:assert');

// A face filling x 0.4..0.6, y 0.3..0.6 of the image.
const face = Array.from({ length: 478 }, (_, i) => ({ x: 0.4 + 0.2 * ((i * 7) % 11) / 10, y: 0.3 + 0.3 * ((i * 5) % 13) / 12 }));
/** Body landmarks with one hand (subject's right: 16 wrist, 18 pinky, 20 index, 22 thumb) at (x, y). */
function body(x, y, vis = 0.9) {
  const lm = Array.from({ length: 33 }, () => ({ x: 0.5, y: 0.95, visibility: 0.9 }));
  for (const [i, dx, dy] of [[16, 0, 0.06], [18, -0.02, 0], [20, 0.02, -0.01], [22, 0.03, 0.02]]) lm[i] = { x: x + dx, y: y + dy, visibility: vis };
  for (const i of [15, 17, 19, 21]) lm[i] = { x: 0.8, y: 0.95, visibility: vis };   // the other hand, low and aside
  return lm;
}

test('a hand over the middle of the face covers it; one beside it or down low does not', async () => {
  const { handOverFace } = await import('../src/occlusion.js');
  assert.ok(handOverFace(face, body(0.5, 0.42)) > 0.3, 'hand over the face');
  assert.ok(handOverFace(face, body(0.85, 0.45)) < 0.05, 'hand beside the face');
  assert.strictEqual(handOverFace(face, body(0.5, 0.95)), 0, 'hand low');
  assert.strictEqual(handOverFace(face, body(0.5, 0.42, 0.1)), 0, 'hand points the body tracker is unsure of');
  assert.strictEqual(handOverFace(null, body(0.5, 0.42)), 0);
  assert.strictEqual(handOverFace(face, null), 0);
});

test('the gate turns on at once and off only after the hand has stayed away a moment', async () => {
  const { OcclusionGate } = await import('../src/occlusion.js');
  const g = new OcclusionGate();
  assert.strictEqual(g.update(0.05, 0), false);
  assert.strictEqual(g.update(0.4, 33), true);
  assert.strictEqual(g.update(0.15, 66), true, 'still partly over the face');
  assert.strictEqual(g.update(0.0, 100), true, 'just left: wait');
  assert.strictEqual(g.update(0.0, 400), false);
});

const RAW = (yaw, t, extra = {}) => ({ yaw, pitch: 0, roll: 0, x: 0, y: 0, z: 0, blinkL: 0, blinkR: 0, jaw: 0, gaze: 0, t, ...extra });

test('while the face is covered the head holds where it was before the hand arrived, then picks up without a jump', async () => {
  const { PoseFilter } = await import('../src/tracking.js');
  const { DEFAULTS } = await import('../src/settings.js');
  const s = DEFAULTS(); s.tracking.mirror = false; s.tracking.predict = 0;
  const f = new PoseFilter();
  let now = 0, seq = 0, p;
  const step = (yaw, occluded, extra) => { now += 1000 / 30; p = f.update(RAW(yaw, now, extra), s, 1 / 30, now, ++seq, occluded); return p; };
  for (let i = 0; i < 60; i++) step(0.2, false);
  // The hand comes in: the last 3 frames before it is detected are already twisted.
  step(0.5, false); step(0.8, false); step(1.0, false);
  for (let i = 0; i < 30; i++) step(1.2, true, { jaw: 0.9, blinkL: 1, blinkR: 1 });
  assert.ok(p.occluded, 'occluded flag');
  assert.ok(Math.abs(p.headYaw - 0.2) < 0.08, `head should hold ~0.2, is ${p.headYaw}`);
  assert.ok(!p.blinkL && !p.blinkR, 'no blink from a covered face');
  // Hand gone, face back where it was: no swing.
  let maxDev = 0;
  for (let i = 0; i < 30; i++) { step(0.2, false); maxDev = Math.max(maxDev, Math.abs(p.headYaw - 0.2)); }
  assert.ok(!p.occluded);
  assert.ok(maxDev < 0.08, `swung by ${maxDev}`);
});
