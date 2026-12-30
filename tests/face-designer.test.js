// The designed face (Face designer) on this fork: fitted to the skin, moved by the floating eyes' motion,
// and fed with eyebrows and smile from tracking.
const { test } = require('node:test');
const assert = require('node:assert');

// composeState builds ImageData; Node has none.
globalThis.ImageData ??= class { constructor(data, width, height) { Object.assign(this, { data, width, height }); } };

/** A 64×64 skin whose front face is the 8 rows of 8 hex colours given (one letter per pixel). */
function skin(rows, colours) {
  const data = { width: 64, height: 64, data: new Uint8ClampedArray(64 * 64 * 4) };
  rows.forEach((row, r) => [...row].forEach((ch, c) => {
    const h = colours[ch], k = ((8 + r) * 64 + 8 + c) * 4;
    data.data.set([parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16), 255], k);
  }));
  return { data, scale: 1 };
}
const COLOURS = { h: '#3b2a1a', s: '#c99674', w: '#ffffff', b: '#3355aa', m: '#8a4a3a', e: '#5a3a20' };
// Eyebrows on row 3 (not hair-coloured), eyes on row 4: white + blue on the left, blue + white on the right.
const FACE = ['hhhhhhhh', 'hhhhhhhh', 'hsssssss', 'seesseeS'.replace('S', 's'), 'swbssbws', 'ssssssss', 'ssmmmmss', 'ssssssss'];

test('the face is read like the floating eyes read it: eyes, irises, eyebrows, mouth', async () => {
  const { faceFeatures } = await import('../src/faces.js');
  const f = faceFeatures(skin(FACE, COLOURS), false);
  assert.strictEqual(f.tone, '#c99674');
  const [R, L] = f.eyes;
  assert.deepStrictEqual([R.side, R.rows, R.cols, R.iris, R.slide], ['R', [4], [1, 2], [2], [-1, 0]]);
  assert.deepStrictEqual([L.side, L.cols, L.iris, L.slide], ['L', [5, 6], [5], [0, 1]]);
  assert.deepStrictEqual(R.irisColors, [['#3355aa']]);
  assert.deepStrictEqual(R.white, [['#ffffff', '#ffffff']], 'the iris is replaced by the white next to it');
  assert.deepStrictEqual(R.brow, { row: 3, colors: ['#5a3a20', '#5a3a20'] });
  assert.deepStrictEqual(f.mouth, { row: 6, cols: [2, 3, 4, 5], colors: ['#8a4a3a', '#8a4a3a', '#8a4a3a', '#8a4a3a'] });
});

test('a plain line drawn on top of a two-row eye is its eyebrow, not part of the eye', async () => {
  const { faceFeatures } = await import('../src/faces.js');
  // The built-in skin's look: a brown row right on top of white + blue.
  const f = faceFeatures(skin(['hhhhhhhh', 'hhhhhhhh', 'hsssssss', 'seesseeS'.replace('S', 's'), 'swbssbws', 'ssssssss', 'sssmmsss', 'ssssssss'],
    { ...COLOURS, e: '#6b4a35' }), false);
  for (const e of f.eyes) {
    assert.deepStrictEqual(e.rows, [4]);
    assert.ok(e.brow && e.brow.row === 3, JSON.stringify(e.brow));
    assert.deepStrictEqual(e.irisColors, [['#3355aa']]);
  }
});

test('fitted to the skin, the designed face sits where the skin\'s own features are', async () => {
  const { faceFeatures } = await import('../src/faces.js');
  const { fitRig } = await import('../src/face-fit.js');
  const { rig, patch } = fitRig(faceFeatures(skin(FACE, COLOURS), false), { useEyes: true });
  assert.strictEqual(rig.useEyes, true, 'switches are kept');
  assert.strictEqual(rig.useMouth, false);
  assert.strictEqual(rig.autoFit, true);
  const { eye, pupil, brow, closed } = rig.sides.R;
  assert.deepStrictEqual([eye.x, eye.y, eye.w, eye.h], [2, 4.5, 2, 1]);
  assert.deepStrictEqual([pupil.dx, pupil.w, pupil.h, pupil.clip], [0.5, 1, 1, true]);
  // As much room each way as the floating iris has, plus the bit past the corner it may peek.
  assert.ok(Math.abs(pupil.rangeLeft - 1.3) < 1e-9 && Math.abs(pupil.rangeRight - 0.3) < 1e-9, `${pupil.rangeLeft} ${pupil.rangeRight}`);
  assert.deepStrictEqual([brow.show, brow.dy, brow.w], [true, -1, 2]);
  assert.strictEqual(closed.sprite.px.at(-1) !== closed.sprite.px[0], true, 'the closed eye has its lashes at the bottom');
  // The eyes mirror each other, so they are edited as one.
  assert.strictEqual(rig.separate.pupil, false);
  // The mouth is a line as thick as the skin's, in the skin's colour.
  assert.deepStrictEqual([rig.mouth.x, rig.mouth.y, rig.mouth.w, rig.mouth.line, rig.mouth.restWidth], [4, 6.5, 4, '#8a4a3a', 1]);
  // Under it, the skin's eyes are eyelid, its eyebrows and mouth are skin.
  const at = (r, c) => patch[r * 8 + c];
  assert.ok(at(4, 1) && at(4, 2) && at(4, 5) && at(4, 6));
  assert.strictEqual(at(3, 1), '#c99674');
  assert.strictEqual(at(6, 3), '#c99674');
  assert.strictEqual(at(5, 3), null, 'the rest of the face is left alone');
});

test('a skin without readable eyes is not fitted', async () => {
  const { faceFeatures } = await import('../src/faces.js');
  const { fitRig } = await import('../src/face-fit.js');
  const plain = skin(Array(8).fill('ssssssss'), COLOURS);
  assert.strictEqual(fitRig(faceFeatures(plain, false)), null);
});

test('the pupils follow the floating eyes\' motion when there is one, the pose otherwise', async () => {
  const { rigInput } = await import('../src/facerig.js');
  const pose = { gazeX: 0.2, gazeY: 0.4, lidL: 0.1, blinkR: true, browL: 0.5, browR: -2, smile: 0.7, mouthLevel: 1, talk: 0.4 };
  const plain = rigInput(pose);
  assert.strictEqual(plain.gx, 0.2);
  assert.strictEqual(plain.gy, -0.4, 'down in the pose is up negative here');
  assert.deepStrictEqual([plain.lidL, plain.lidR], [0.1, 1]);
  assert.deepStrictEqual([plain.browL, plain.browR, plain.smile], [0.5, -1, 0.7]);
  const moved = rigInput(pose, { x: -0.8, y: 0.5, lid: { L: 0.3, R: 0.6 } });
  assert.deepStrictEqual([moved.gx, moved.gy, moved.lidL, moved.lidR], [-0.8, -0.5, 0.3, 0.6]);
  assert.deepStrictEqual(rigInput({}), { gx: 0, gy: 0, browL: 0, browR: 0, tiltL: 0, tiltR: 0, smile: 0, lidL: 0, lidR: 0, wide: 0, happy: 0, heart: 0, slant: 0, level: 0, open: 0 });
});

test('a mirrored eye swaps its look ranges: more room on the left of one eye is on the right of the other', async () => {
  const { RIG_DEFAULTS, sideOf, mirrorSide } = await import('../src/facerig.js');
  const rig = RIG_DEFAULTS();
  Object.assign(rig.sides.R.pupil, { rangeLeft: 1.3, rangeRight: 0.3 });
  const L = sideOf(rig, 'L').pupil;
  assert.deepStrictEqual([L.rangeLeft, L.rangeRight], [0.3, 1.3]);
  const m = mirrorSide(rig.sides.R).pupil;
  assert.deepStrictEqual([m.rangeLeft, m.rangeRight], [0.3, 1.3]);
});

test('settings from older versions: one switch, one mirror, one look range', async () => {
  const { mergeImported, DEFAULTS } = await import('../src/settings.js');
  const s = mergeImported({ face: { rig: { enabled: true, mirror: false, sides: { R: { pupil: { rangeX: 0.9 } } } } } });
  assert.deepStrictEqual([s.face.rig.useEyes, s.face.rig.useMouth], [true, true]);
  assert.ok(Object.values(s.face.rig.separate).every(Boolean));
  assert.deepStrictEqual([s.face.rig.sides.R.pupil.rangeLeft, s.face.rig.sides.R.pupil.rangeRight], [0.9, 0.9]);
  assert.ok(!('enabled' in s.face.rig) && !('mirror' in s.face.rig) && !('rangeX' in s.face.rig.sides.R.pupil));
  const d = DEFAULTS().face.rig;
  assert.deepStrictEqual([d.useEyes, d.useMouth], [true, false], 'animated eyes on, designed mouth off until you turn it on');
});

test('under designed eyes the Default face replaces the Normal one, only on the eye rows when the mouth is simple', async () => {
  const { composeState } = await import('../src/faces.js');
  const { DEFAULTS } = await import('../src/settings.js');
  const s = DEFAULTS();
  const one = (row, c, col) => { const p = Array(64).fill(null); p[row * 8 + c] = col; return p; };
  s.face.patches = { neutral: one(6, 2, '#000001'), designed: one(4, 1, '#000002') };
  s.face.patches.designed[6 * 8 + 3] = '#000003';
  const sk = skin(FACE, COLOURS);
  const px = (img, r, c) => '#' + [...img.data.slice(((8 + r) * 64 + 8 + c) * 4, ((8 + r) * 64 + 8 + c) * 4 + 3)].map((v) => v.toString(16).padStart(2, '0')).join('');
  const both = composeState(sk, s, { designedEyes: true, designedMouth: true });
  assert.deepStrictEqual([px(both, 4, 1), px(both, 6, 3), px(both, 6, 2)], ['#000002', '#000003', '#8a4a3a']);
  const eyesOnly = composeState(sk, s, { designedEyes: true, designedMouth: false, split: 6 });
  assert.deepStrictEqual([px(eyesOnly, 4, 1), px(eyesOnly, 6, 3), px(eyesOnly, 6, 2)], ['#000002', '#8a4a3a', '#000001']);
  const none = composeState(sk, s, {});
  assert.deepStrictEqual([px(none, 4, 1), px(none, 6, 2)], ['#ffffff', '#000001']);
});

test('eyebrows and smile: relative to the calibrated face, mirrored, eased, and back to rest without a face', async () => {
  const { PoseFilter, expressionValues } = await import('../src/tracking.js');
  const { DEFAULTS } = await import('../src/settings.js');
  assert.deepStrictEqual(expressionValues({ browInnerUp: 0.4, browOuterUpLeft: 0.6, browDownRight: 0.3, mouthSmileLeft: 0.8, mouthSmileRight: 0.6 }),
    { browL: 0.5, browR: 0.2 - 0.3, browTiltL: 0.4 - 0.6, browTiltR: 0.4 - 0.3, smile: 0.7 });
  const s = DEFAULTS(); s.tracking.mirror = false;
  s.tracking.neutral = { yaw: 0, pitch: 0, roll: 0, x: 0, y: 0, gaze: 0, gazeY: 0, browL: 0.1, browR: 0.1, smile: 0.05 };
  const f = new PoseFilter();
  const raw = (t) => ({ yaw: 0, pitch: 0, roll: 0, x: 0, y: 0, z: 0, blinkL: 0.05, blinkR: 0.05, jaw: 0, gaze: 0, gazeY: 0, t, browL: 0.4, browR: 0.1, smile: 0.4 });
  let p, now = 0;
  p = f.update(raw(now += 33), s, 1 / 30, now, 1);
  assert.ok(p.browL > 0 && p.browL < 0.9, `eased, not jumped: ${p.browL}`);
  for (let i = 2; i < 40; i++) p = f.update(raw(now += 33), s, 1 / 30, now, i);
  assert.ok(Math.abs(p.browL - 0.9) < 0.02 && Math.abs(p.browR) < 0.02 && Math.abs(p.smile - 0.7) < 0.02, JSON.stringify(p));
  s.tracking.mirror = true;
  for (let i = 40; i < 80; i++) p = f.update(raw(now += 33), s, 1 / 30, now, i);
  assert.ok(Math.abs(p.browR - 0.9) < 0.02 && Math.abs(p.browL) < 0.02, 'mirrored: the other eyebrow');
  for (let i = 0; i < 40; i++) p = f.update(null, s, 1 / 30, now += 33, 80);
  assert.ok(Math.abs(p.browR) < 0.02 && Math.abs(p.smile) < 0.02, 'no face: back to rest');
});

test('the overlay gets the eyebrows and smile', async () => {
  const { packPose } = await import('../src/sync.js');
  const msg = packPose({ headYaw: 0, headPitch: 0, headRoll: 0, lean: 0, browL: 0.12345, browR: -0.5, smile: 0.25, talk: 0 }, 1);
  assert.deepStrictEqual([msg.browL, msg.browR, msg.smile], [0.123, -0.5, 0.25]);
});

test('brow tilt: worried lifts the inner ends, angry drops them, mirrored per side', async () => {
  const { expressionValues } = await import('../src/tracking.js');
  const worried = expressionValues({ browInnerUp: 0.8 });
  assert.ok(worried.browTiltL > 0.5 && worried.browTiltR > 0.5);
  const angry = expressionValues({ browDownLeft: 0.7, browDownRight: 0.7 });
  assert.ok(angry.browTiltL < -0.5 && angry.browL < -0.5, 'angry lowers and tilts down');
  const surprised = expressionValues({ browInnerUp: 0.8, browOuterUpLeft: 0.8, browOuterUpRight: 0.8 });
  assert.ok(surprised.browL > 0.7 && Math.abs(surprised.browTiltL) < 1e-9, 'surprise raises without tilting');
});

test('eyebrow expressiveness 0 holds the brows still; 2 moves them further', async () => {
  const { PoseFilter } = await import('../src/tracking.js');
  const { DEFAULTS } = await import('../src/settings.js');
  const run = (amount) => {
    const s = DEFAULTS(); s.tracking.mirror = false; s.face.browAmount = amount;
    s.tracking.neutral = { yaw: 0, pitch: 0, roll: 0, x: 0, y: 0, gaze: 0, gazeY: 0, browL: 0, browR: 0, browTiltL: 0, browTiltR: 0, smile: 0 };
    const f = new PoseFilter(); let p, now = 0;
    for (let i = 1; i < 40; i++) p = f.update({ yaw: 0, pitch: 0, roll: 0, x: 0, y: 0, z: 0, blinkL: 0.05, blinkR: 0.05, jaw: 0, gaze: 0, gazeY: 0, t: now += 33, browL: 0.1, browR: 0.1, browTiltL: -0.1, browTiltR: -0.1, smile: 0 }, s, 1 / 30, now, i);
    return p;
  };
  assert.ok(Math.abs(run(0).browL) < 1e-6 && Math.abs(run(0).browTiltL) < 1e-6);
  const one = run(1), two = run(2);
  assert.ok(two.browL > one.browL * 1.8 && two.browTiltL < one.browTiltL * 1.8, JSON.stringify({ one: one.browTiltL, two: two.browTiltL }));
});

test('floating and designed eyes became one: old settings keep the eyes they had', async () => {
  const { mergeImported, DEFAULTS } = await import('../src/settings.js');
  assert.strictEqual(DEFAULTS().face.rig.useEyes, true, 'animated eyes are the default');
  // Floating irises on (the old default), designed eyes off: animated eyes.
  assert.strictEqual(mergeImported({ model: { floatingEyes: true }, face: { rig: { useEyes: false } } }).face.rig.useEyes, true);
  assert.strictEqual(mergeImported({ model: {} }).face.rig.useEyes, true);
  // Floating eyes turned off and no designed eyes: the skin's pixel eyes stay.
  assert.strictEqual(mergeImported({ model: { floatingEyes: false }, face: { rig: { useEyes: false } } }).face.rig.useEyes, false);
  // Designed eyes on: animated eyes.
  assert.strictEqual(mergeImported({ model: { floatingEyes: false }, face: { rig: { useEyes: true } } }).face.rig.useEyes, true);
  // Once migrated, turning the eyes off sticks.
  const s = mergeImported({ face: { eyesVersion: 2, rig: { useEyes: false } } });
  assert.strictEqual(s.face.rig.useEyes, false);
  assert.ok(!('floatingEyes' in s.model));
});
