// Gaze: where each iris sits between the corners of its eye, turned into look left / ahead / right.
const { test } = require('node:test');
const assert = require('node:assert');

/** 478 face points with the two eyes' corners and iris centres placed; t = iris position 0..1 from image-left corner. */
function face(t) {
  const lm = Array.from({ length: 478 }, () => ({ x: 0.5, y: 0.5, z: 0 }));
  const eye = (a, b, iris, x0) => { lm[a] = { x: x0, y: 0.4, z: 0 }; lm[b] = { x: x0 + 0.1, y: 0.4, z: 0 }; lm[iris] = { x: x0 + 0.1 * t, y: 0.4, z: 0 }; };
  eye(33, 133, 468, 0.3);    // subject's right eye: outer corner on the image left
  eye(362, 263, 473, 0.6);   // subject's left eye: inner corner on the image left
  return lm;
}

test('the iris offset is 0 in the middle of the eye and grows towards the image right', async () => {
  const { irisOffset } = await import('../src/gaze.js');
  assert.ok(Math.abs(irisOffset(face(0.5))) < 1e-9);
  assert.ok(Math.abs(irisOffset(face(0.75)) - 0.5) < 1e-9);
  assert.ok(Math.abs(irisOffset(face(0.25)) + 0.5) < 1e-9);
});

test('without iris points there is no offset', async () => {
  const { irisOffset } = await import('../src/gaze.js');
  assert.strictEqual(irisOffset(face(0.5).slice(0, 468)), null);
  assert.strictEqual(irisOffset(null), null);
});

test('the gate switches past the threshold and only comes back well inside it', async () => {
  const { GazeGate } = await import('../src/gaze.js');
  const g = new GazeGate();
  assert.strictEqual(g.update(0.1, 0.25), 0);
  assert.strictEqual(g.update(0.3, 0.25), 1);
  assert.strictEqual(g.update(0.2, 0.25), 1);    // inside the threshold but not by enough: stays
  assert.strictEqual(g.update(0.1, 0.25), 0);
  assert.strictEqual(g.update(-0.3, 0.25), -1);
  assert.strictEqual(g.update(0.3, 0.25), 1);    // straight across
});

/** Runs the head filter for `seconds` at 30 fps on a raw face with this gaze; returns the last pose. */
async function gazeRun(gaze, opts = {}, seconds = 0.6, f = null, s = null) {
  const { PoseFilter } = await import('../src/tracking.js');
  const { DEFAULTS } = await import('../src/settings.js');
  s ||= DEFAULTS();
  Object.assign(s.tracking, opts);
  f ||= new PoseFilter();
  let p;
  for (let i = 0; i < seconds * 30; i++) {
    const now = 1000 + (f._gt = (f._gt || 0) + 1000 / 30);
    const shut = opts.blink ? 1 : 0;
    p = f.update({ yaw: 0, pitch: 0, roll: 0, x: 0, blinkL: shut, blinkR: shut, gaze }, s, 1 / 30, now, (f._seq = (f._seq || 0) + 1));
  }
  return { p, f, s };
}

test('eyes looking to the image right look right on the avatar; mirrored, left', async () => {
  assert.strictEqual((await gazeRun(0.5, { mirror: false })).p.gaze, 1);
  assert.strictEqual((await gazeRun(0.5, { mirror: true })).p.gaze, -1);
  assert.strictEqual((await gazeRun(-0.5, { mirror: false })).p.gaze, -1);
  assert.strictEqual((await gazeRun(0.02, { mirror: false })).p.gaze, 0);
});

test('a blink keeps the eyes where they were looking', async () => {
  const { p, f, s } = await gazeRun(0.5, { mirror: false });
  assert.strictEqual(p.gaze, 1);
  // Eyes shut: the iris points jump around, the gaze must not.
  assert.strictEqual((await gazeRun(-0.5, { mirror: false, blink: true }, 0.3, f, s)).p.gaze, 1);
});

test('iris movement can be switched off, and the calibrated gaze is the centre', async () => {
  assert.strictEqual((await gazeRun(0.5, { mirror: false, eyes: false })).p.gaze, 0);
  const { DEFAULTS } = await import('../src/settings.js');
  const s = DEFAULTS();
  s.tracking.neutral.gaze = 0.5;
  assert.strictEqual((await gazeRun(0.5, { mirror: false }, 0.6, null, s)).p.gaze, 0);
});

test('the gaze goes back to centre when the face is lost', async () => {
  const { f, s } = await gazeRun(0.5, { mirror: false });
  const p = f.update(null, s, 1 / 30, 1000 + f._gt + 40, f._seq);
  assert.strictEqual(p.gaze, 0);
});

test('besides left/ahead/right, the filter gives a smooth gaze for floating irises', async () => {
  const small = (await gazeRun(0.06, { mirror: false })).p;
  assert.strictEqual(small.gaze, 0);                 // not far enough for the pixel faces…
  assert.ok(small.gazeX > 0.1 && small.gazeX < 0.4, `gazeX ${small.gazeX}`);   // …but the floating iris already leans
  assert.ok(Math.abs((await gazeRun(0.5, { mirror: false })).p.gazeX - 1) < 1e-9);   // clamped
  assert.ok((await gazeRun(0.06, { mirror: true })).p.gazeX < -0.1);
  assert.strictEqual((await gazeRun(0.5, { mirror: false })).p.eyesTracked, true);
  assert.strictEqual((await gazeRun(0.5, { mirror: false, eyes: false })).p.eyesTracked, false);
});

test('vertical gaze and how closed each eye is come out of the filter', async () => {
  const { PoseFilter } = await import('../src/tracking.js');
  const { DEFAULTS } = await import('../src/settings.js');
  const s = DEFAULTS(); s.tracking.mirror = false; s.tracking.winks = true;
  const f = new PoseFilter();
  let p;
  // Looking down, right eye (subject's) half closed, left eye open.
  for (let i = 0; i < 20; i++) p = f.update({ yaw: 0, pitch: 0, roll: 0, x: 0, blinkL: 0.05, blinkR: 0.4, gaze: 0, gazeY: 0.3 }, s, 1 / 30, 1000 + i * 33, i + 1);
  assert.ok(p.gazeY > 0.5, `gazeY ${p.gazeY}`);
  assert.ok(p.lidR > 0.3 && p.lidR < 0.95, `lidR ${p.lidR}`);
  assert.ok(p.lidL < 0.05, `lidL ${p.lidL}`);
  // Mirrored, the avatar's eyes swap.
  s.tracking.mirror = true;
  const g = new PoseFilter();
  for (let i = 0; i < 20; i++) p = g.update({ yaw: 0, pitch: 0, roll: 0, x: 0, blinkL: 0.05, blinkR: 0.4, gaze: 0, gazeY: 0 }, s, 1 / 30, 1000 + i * 33, i + 1);
  assert.ok(p.lidL > 0.3 && p.lidR < 0.05);
});

test('a tilted head reads the same gaze once the image aspect is taken into account', async () => {
  const { irisOffset } = await import('../src/gaze.js');
  // A 4:3 image, head rolled 30°: the corner line is tilted on screen and the iris sits in the middle
  // of the eye, a little above that line (as it does in a real eye). In square units it reads 0;
  // read in raw (unequal) units the tilt leaks its height into the sideways reading.
  const aspect = 4 / 3, ang = Math.PI / 6, L = 0.1;
  const lm = Array.from({ length: 478 }, () => ({ x: 0.5, y: 0.5, z: 0 }));
  // f along the eye, u across it (up), both in square units of the eye's width.
  const at = (x0, y0, f, u = 0) => ({ x: x0 + (Math.cos(ang) * L * f + Math.sin(ang) * L * u) / aspect, y: y0 + Math.sin(ang) * L * f - Math.cos(ang) * L * u, z: 0 });
  for (const [a, b, i, x0] of [[33, 133, 468, 0.3], [362, 263, 473, 0.6]]) { lm[a] = at(x0, 0.4, 0); lm[b] = at(x0, 0.4, 1); lm[i] = at(x0, 0.4, 0.5, 0.15); }
  assert.ok(Math.abs(irisOffset(lm, aspect)) < 1e-9);
  assert.ok(Math.abs(irisOffset(lm, 1)) > 0.01, 'without the aspect the tilt bends the reading');
});

test('the eye the camera sees squarely counts more than a foreshortened one', async () => {
  const { irisOffset } = await import('../src/gaze.js');
  const lm = face(0.5);
  // Head turned: the subject's left eye looks half as wide, and its iris reads off-centre.
  lm[263] = { x: 0.65, y: 0.4, z: 0 }; lm[473] = { x: 0.65, y: 0.4, z: 0 };   // iris at its right corner: +1
  const v = irisOffset(lm);
  assert.ok(v > 0 && v < 0.5, `weighted towards the wide eye's 0, not the plain average 0.5: ${v}`);
});

test('irisDrop: how far the irises sit below the corner lines, as a fraction of the eye width', async () => {
  const { irisDrop } = await import('../src/gaze.js');
  const lm = face(0.5);
  lm[468] = { ...lm[468], y: 0.41 }; lm[473] = { ...lm[473], y: 0.41 };
  assert.ok(Math.abs(irisDrop(lm) - 0.1) < 1e-9);
  assert.strictEqual(irisDrop(null), null);
});
