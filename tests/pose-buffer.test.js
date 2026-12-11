// The overlay draws a little behind real time and interpolates between the poses it received,
// so uneven WebSocket delivery doesn't show as steps in the stream.
const { test } = require('node:test');
const assert = require('node:assert');

const load = () => import('../src/pose-buffer.js');
const pose = (t, extra = {}) => ({ type: 'pose', t, headYaw: 0, headPitch: 0, headRoll: 0, lean: 0, blinkL: false, blinkR: false, mouthLevel: 0, talk: 0, ...extra });

test('a pose between two received ones is interpolated', async () => {
  const { PoseBuffer } = await load();
  const b = new PoseBuffer();
  b.push(pose(0, { headYaw: 0 }), 1000);
  b.push(pose(20, { headYaw: 1 }), 1020);
  // Render time = sender time 10, half way between the two poses.
  const p = b.sample(1000 + 10 + b.delay);
  assert.ok(Math.abs(p.headYaw - 0.5) < 1e-6, `headYaw ${p.headYaw}`);
});

test('poses that arrive unevenly still give an even movement', async () => {
  const { PoseBuffer } = await load();
  const b = new PoseBuffer();
  const jitter = [0, 9, 2, 14, 1, 7, 12, 3, 0, 10, 5, 13, 2, 8, 0, 11];
  const out = [];
  let next = 0;
  // Sender: a steady turn, one pose every 33 ms (app minimised). Arrival: 0-14 ms late.
  for (let frame = 0; frame < 200; frame++) {
    const now = 5000 + frame * (1000 / 60);
    while (next * 33 + 5000 + jitter[next % jitter.length] <= now) {
      b.push(pose(next * 33, { headYaw: next * 33 * 0.001 }), next * 33 + 5000 + jitter[next % jitter.length]);
      next++;
    }
    if (frame > 30) out.push(b.sample(now).headYaw);
  }
  const steps = out.slice(1).map((v, i) => v - out[i]);
  const ideal = (1000 / 60) * 0.001;
  for (const s of steps) assert.ok(Math.abs(s - ideal) < ideal * 0.25, `step ${s.toFixed(5)} vs ${ideal.toFixed(5)}`);
});

test('rotations are interpolated along the shortest path', async () => {
  const { PoseBuffer } = await load();
  const b = new PoseBuffer();
  const s = Math.SQRT1_2;
  const arm = (q) => ({ left: { q, qe: [0, 0, 0, 1], w: 1, seen: true }, right: { q: [0, 0, 0, 1], qe: [0, 0, 0, 1], w: 0, seen: false } });
  b.push(pose(0, { arms: arm([0, 0, 0, 1]) }), 1000);
  b.push(pose(20, { arms: arm([0, -s, 0, -s]) }), 1020);   // 90° about Y, written with the opposite sign
  const q = b.sample(1010 + b.delay).arms.left.q;
  const angle = 2 * Math.acos(Math.min(1, Math.abs(q[3])));
  assert.ok(Math.abs(angle - Math.PI / 4) < 1e-3, `angle ${angle}`);
  assert.ok(Math.abs(Math.hypot(...q) - 1) < 1e-6);
});

test('blinks, mouth level and hand state switch, never blend', async () => {
  const { PoseBuffer } = await load();
  const b = new PoseBuffer();
  const hands = (closed) => ({ left: { closed, seen: true }, right: { closed: false, seen: false } });
  b.push(pose(0, { blinkL: false, mouthLevel: 0, hands: hands(false) }), 1000);
  b.push(pose(20, { blinkL: true, mouthLevel: 3, hands: hands(true) }), 1020);
  const early = b.sample(1004 + b.delay), late = b.sample(1016 + b.delay);
  assert.deepStrictEqual([early.blinkL, early.mouthLevel, early.hands.left.closed], [false, 0, false]);
  assert.deepStrictEqual([late.blinkL, late.mouthLevel, late.hands.left.closed], [true, 3, true]);
});

test('when the stream stalls the last pose is held, not guessed', async () => {
  const { PoseBuffer } = await load();
  const b = new PoseBuffer();
  b.push(pose(0, { headYaw: 0 }), 1000);
  b.push(pose(20, { headYaw: 1 }), 1020);
  assert.strictEqual(b.sample(3000).headYaw, 1);
});

test('a reloaded control page (its clock starts over) is followed at once', async () => {
  const { PoseBuffer } = await load();
  const b = new PoseBuffer();
  b.push(pose(90000, { headYaw: 0 }), 1000);
  b.push(pose(90020, { headYaw: 0.2 }), 1020);
  b.push(pose(50, { headYaw: 1 }), 2000);
  assert.strictEqual(b.sample(2001).headYaw, 1);
});

test('poses without a time (an older control page) are drawn as they arrive', async () => {
  const { PoseBuffer } = await load();
  const b = new PoseBuffer();
  const p = pose(0, { headYaw: 0.7 });
  delete p.t;
  b.push(p, 1000);
  assert.strictEqual(b.sample(1001).headYaw, 0.7);
});

test('the gaze reaches the overlay and switches, never blends', async () => {
  const { PoseBuffer } = await import('../src/pose-buffer.js');
  const { packPose } = await import('../src/sync.js');
  const pose = (gaze) => ({ headYaw: 0, headPitch: 0, headRoll: 0, lean: 0, blinkL: false, blinkR: false, mouthLevel: 0, talk: 0, gaze });
  const b = new PoseBuffer();
  for (let i = 0; i < 6; i++) b.push(packPose(pose(i < 3 ? -1 : 1), i * 33), 1000 + i * 33);
  const seen = new Set();
  for (let now = 1000; now < 1300; now += 5) seen.add(b.sample(now).gaze);
  assert.deepStrictEqual([...seen].sort(), [-1, 1]);
});
