// Only the streamer's own arms may move the avatar: no guessed arms, no one-sample ghosts, no jumps.
// The scores are what the real body model gave for a rendered person (tests/e2e/body-owner.test.js).
const { test } = require('node:test');
const assert = require('node:assert');

// A body in front of the camera, hands raised. World: metres, y down. at(): overrides for single points.
function body({ image = {}, world = {} } = {}) {
  const im = Array.from({ length: 33 }, () => ({ x: 0.5, y: 0.5, visibility: 1, presence: 1 }));
  const wo = Array.from({ length: 33 }, () => ({ x: 0, y: 0, z: 0 }));
  const put = (i, x, y, z = 0) => { wo[i] = { x, y, z }; im[i] = { x: 0.5 + x * 0.7, y: 0.7 + y * 0.7, visibility: 1, presence: 1 }; };
  for (const [s, k] of [[1, 0], [-1, 1]]) {   // the person's left is on the right of the image
    put(11 + k, 0.17 * s, -0.45); put(13 + k, 0.4 * s, -0.33); put(15 + k, 0.42 * s, -0.56);
    put(17 + k, 0.44 * s, -0.63, 0.01); put(19 + k, 0.4 * s, -0.65); put(21 + k, 0.38 * s, -0.6);
  }
  for (const i in image) im[i] = { ...im[i], ...image[i] };
  for (const i in world) wo[i] = { ...wo[i], ...world[i] };
  return { image: im, world: wo };
}

async function rig() {
  const { ArmFilter } = await import('../src/arms.js');
  const { DEFAULTS } = await import('../src/settings.js');
  const s = DEFAULTS(); s.tracking.mirror = false;
  const f = new ArmFilter();
  let t = 1000;
  const feed = (b, n = 1) => {   // n body samples, 66 ms apart, drawn at 60 fps
    let arms;
    for (let i = 0; i < n; i++) { const at = t, d = b && { image: b.image, world: b.world.slice() }; for (let k = 0; k < 4; k++) { t += 16.5; arms = f.update(d?.image ?? null, d?.world ?? null, s, 0.0165, t, at); } }
    return arms;
  };
  return { feed, s, f };
}

test('arms really in view are tracked', async () => {
  const { feed } = await rig();
  const a = feed(body(), 4);
  assert.ok(a.left.seen && a.right.seen);
});

test('an arm the model only guesses (not present) is ignored, even when it calls it visible', async () => {
  const { feed } = await rig();
  const a = feed(body({ image: { 13: { visibility: 0.81, presence: 0.26 }, 15: { visibility: 0.9, presence: 0.16 } } }), 10);
  assert.equal(a.left.seen, false);
  assert.ok(a.right.seen);
});

test('a wrist far outside the picture is a guess', async () => {
  const { feed } = await rig();
  assert.equal(feed(body({ image: { 15: { y: 1.25 } } }), 10).left.seen, false);
});

test('something that looks like an arm for one or two samples moves nothing', async () => {
  const { feed } = await rig();
  const none = body({ image: { 15: { visibility: 0.1 }, 16: { visibility: 0.1 } } });
  feed(none, 5);
  let a = feed(body(), 2);
  assert.ok(!a.left.seen && a.left.w < 0.01);
  assert.ok(a.left.candidate, 'but the body tracker is told to look closer');
  a = feed(none, 1);
  assert.equal(a.left.candidate, false);
});

test('a short drop in confidence does not let go of the arm, a longer one does', async () => {
  const { feed } = await rig();
  feed(body(), 10);
  const gone = body({ image: { 13: { visibility: 0.7, presence: 0.6 }, 15: { visibility: 0.1, presence: 0.1 } } });
  assert.ok(feed(gone, 1).left.seen);
  assert.ok(feed(body(), 2).left.seen);
  assert.equal(feed(gone, 5).left.seen, false);
});

test('an arm hovering around the threshold does not flicker', async () => {
  const { feed } = await rig();
  feed(body(), 10);
  for (let i = 0; i < 20; i++) assert.ok(feed(body({ image: { 15: { visibility: i % 2 ? 0.62 : 0.74 } } }), 1).left.seen);
});

test('a half-hidden arm is not picked up', async () => {
  const { feed } = await rig();
  assert.equal(feed(body({ image: { 15: { visibility: 0.69, presence: 0.86 } } }), 15).left.seen, false);
});

test('a one-sample jump is dropped; a move that stays is followed', async () => {
  const { feed } = await rig();
  const down = body({ world: { 13: { x: 0.2, y: -0.17 }, 15: { x: 0.2, y: 0.1 }, 17: { x: 0.2, y: 0.17 }, 19: { x: 0.2, y: 0.17 } } });
  const far = body({ world: { 13: { x: 0.1, y: -0.72 }, 15: { x: 0.05, y: -0.98 } } });
  const before = feed(down, 15).left.q.clone();
  assert.ok(feed(far, 1).left.q.angleTo(before) < 0.1, 'the jump');
  assert.ok(feed(down, 3).left.q.angleTo(before) < 0.1);
  assert.ok(feed(far, 10).left.q.angleTo(before) > 1.5, 'the real move');
});

test('impossible arm proportions are ignored', async () => {
  const { feed } = await rig();
  assert.equal(feed(body({ world: { 15: { x: 1.4, y: -0.3 } } }), 10).left.seen, false, 'a metre-long forearm');
});

test('one real arm is not used for both sides', async () => {
  const { feed } = await rig();
  const b = body();
  for (const [from, to] of [[13, 14], [15, 16], [17, 18], [19, 20]]) { b.world[to] = { ...b.world[from], x: b.world[from].x + 0.01 }; b.image[to] = { ...b.image[from], visibility: 0.8, presence: 0.8 }; }
  const a = feed(b, 10);
  assert.ok(a.left.seen);
  assert.equal(a.right.seen, false);
});

test('clasped hands keep both arms', async () => {
  const { feed } = await rig();
  const a = feed(body({ world: { 13: { x: 0.28, y: -0.2 }, 15: { x: 0.02, y: -0.25 }, 14: { x: -0.28, y: -0.2 }, 16: { x: -0.02, y: -0.25 } } }), 10);
  assert.ok(a.left.seen && a.right.seen);
});

test('a raised hand just above the picture keeps its arm', async () => {
  const { feed } = await rig();
  assert.ok(feed(body({ image: { 15: { y: -0.08, visibility: 0.8, presence: 0.99 } } }), 5).left.seen);
});

test('a clear hand is enough when the elbow is just below the picture', async () => {
  const { feed } = await rig();
  assert.ok(feed(body({ image: { 13: { y: 1.05, visibility: 0.88, presence: 0.4 }, 15: { visibility: 0.75, presence: 0.93 } } }), 5).left.seen);
});

test('a hand on the hip counts: poorly visible, but certainly there with a clear elbow', async () => {
  const { feed } = await rig();
  assert.ok(feed(body({ image: { 13: { visibility: 0.9, presence: 0.96 }, 15: { visibility: 0.52, presence: 0.92 } } }), 5).left.seen);
  const { feed: other } = await rig();
  assert.equal(other(body({ image: { 13: { visibility: 0.67, presence: 0.96 }, 15: { visibility: 0.52, presence: 0.95 } } }), 10).left.seen, false, 'unclear elbow: no');
});

const DOWN = [0, -1, 0];
async function bones(arm) {
  const THREE = await import('three');
  const u = new THREE.Vector3(...DOWN).applyQuaternion(arm.q);
  return { u, f: new THREE.Vector3(...DOWN).applyQuaternion(arm.qe).applyQuaternion(arm.q), THREE };
}

test('when the hand leaves the picture the upper arm goes on and the forearm relaxes', async () => {
  const { feed } = await rig();
  feed(body(), 10);
  const gone = { image: { 15: { x: 1.4, visibility: 0.3, presence: 0.1 } }, world: { 13: { x: 0.45, y: -0.45 }, 15: { x: 0.7, y: -0.45 } } };
  const a = feed(body(gone), 30).left;
  assert.ok(a.seen);
  const { u, f } = await bones(a);
  assert.ok(u.x > 0.95, `upper arm out sideways: ${u.toArray()}`);
  assert.ok(u.angleTo(f) < 0.25, 'forearm nearly straight');
  const { feed: fresh } = await rig();
  assert.equal(fresh(body(gone), 10).left.seen, false, 'but an arm never starts without its hand');
});

test('arms are let go when the tracker stops sending samples', async () => {
  const { feed, f, s } = await rig();
  const b = body(); feed(b, 5);
  const w = b.world; let a;
  for (let i = 0, t = 5000; i < 150; i++) a = f.update(b.image, w, s, 0.0165, t += 16.5, 5000);
  assert.equal(a.left.seen, false);
});

test('the direction comes from the image, the depth from the world landmarks', async () => {
  const { armPoints } = await import('../src/arm-points.js');
  const { image, world } = body();
  for (const i of [0, 2, 5, 7, 8]) { const x = (i % 2 ? 0.07 : -0.07) * (i ? 1 : 0), y = -0.65; world[i] = { x, y, z: 0 }; image[i] = { ...image[i], x: 0.5 + x * 0.7, y: 0.7 + y * 0.7 }; }
  world[15] = { x: 0.1, y: 0.2, z: -0.3 };   // the model's idea of the wrist is off; the image isn't
  const p = armPoints(image, world, 1)[15];
  assert.ok(Math.hypot(p.x - 0.25, p.y + 0.11) < 1e-6, JSON.stringify(p));
  assert.equal(p.z, -0.3);
  const wide = armPoints(image.map((q) => ({ ...q, x: 0.5 + (q.x - 0.5) * 9 / 16 })), world, 16 / 9)[15];
  assert.ok(Math.hypot(wide.x - p.x, wide.y - p.y) < 1e-6, 'same for a wide picture');
  assert.equal(armPoints(image, world, NaN)[15].x, world[15].x - world[11].x, 'picture size unknown: world only');
});

test('a raised arm without elbows does not spin around when it sways', async () => {
  const THREE = await import('three');
  const { solveArm } = await import('../src/arms.js');
  const q = new THREE.Quaternion(), qe = new THREE.Quaternion(), last = new THREE.Quaternion(), front = new THREE.Vector3(0, 0, 1);
  for (let i = 0; i < 200; i++) {
    const a = i * 0.2, end = new THREE.Vector3(0.05 * Math.cos(a), 0.5, 0.05 * Math.sin(a));
    solveArm({ elbow: end, wrist: end, hand: null, front, elbows: false, twist: 1, offset: 0, restBend: 0 }, q, qe);
    if (i) assert.ok(q.angleTo(last) < 0.1, `turned ${q.angleTo(last).toFixed(2)} rad at step ${i}`);
    last.copy(q);
  }
});

test('mirroring or changing the elbow setting starts over instead of mixing up the arms', async () => {
  const { feed, s } = await rig();
  feed(body({ image: { 15: { visibility: 0.1 } } }), 10);
  s.tracking.mirror = true;
  const a = feed(body({ image: { 15: { visibility: 0.1 } } }), 5);
  assert.ok(a.left.seen && !a.right.seen);
});
