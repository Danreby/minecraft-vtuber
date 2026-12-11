// The avatar should follow the head and arms closely and evenly: no waiting for the next camera
// frame and then jumping, no heavy lag, and still steady when you hold still.
const { test } = require('node:test');
const assert = require('node:assert');
const { simulate, lag, stutter, spreadOf } = require('./helpers/motion.js');

async function head(fps, signal, noise = 0.004) {
  const { PoseFilter } = await import('../src/tracking.js');
  const { DEFAULTS } = await import('../src/settings.js');
  const s = DEFAULTS(); s.tracking.mirror = false;
  const f = new PoseFilter();
  let seq = 0, lastData = null;
  return simulate({
    hz: 30, fps, truth: signal,
    sample: (t, r, g) => ({ yaw: signal(t) + noise * g(r), pitch: 0, roll: 0, x: 0, y: 0, z: 0, blinkL: 0, blinkR: 0, jaw: 0, gaze: 0, t: t * 1000 }),
    step: (data, sampleT, now, dt) => { if (data !== lastData) { seq++; lastData = data; } return f.update(data, s, dt, now, seq).headYaw; },
  });
}

const sway = (t) => 0.5 * Math.sin(2 * Math.PI * 0.7 * t);

for (const fps of [60, 144]) {
  test(`the head follows closely and evenly at ${fps} Hz`, async () => {
    const o = await head(fps, sway);
    assert.ok(lag(o, fps) <= 60, `lag ${lag(o, fps)} ms`);
    assert.ok(stutter(o, fps) <= 0.17, `stutter ${stutter(o, fps).toFixed(3)}`);
  });
}

test('a still head stays still', async () => {
  const o = await head(60, () => 0.1);
  assert.ok(spreadOf(o, 0.1) * 57.3 < 0.12, `wobbles ${(spreadOf(o, 0.1) * 57.3).toFixed(3)}°`);
});

// Arms: the person's arm swinging up and down sideways, body samples at 15 Hz.
const armAngle = (t) => 0.9 + 0.7 * Math.sin(2 * Math.PI * 0.6 * t);
async function arm(fps, angle, noise = 0.006) {
  const THREE = await import('three');
  const { ArmFilter } = await import('../src/arms.js');
  const { DEFAULTS } = await import('../src/settings.js');
  const s = DEFAULTS(); s.tracking.mirror = false;
  const f = new ArmFilter();
  const DOWN = new THREE.Vector3(0, -1, 0), v = new THREE.Vector3();
  return simulate({
    hz: 15, fps, latency: 30, spread: 30, seed: 5, truth: angle,
    sample: (t, r, g) => {
      const a = angle(t), n = () => noise * g(r);
      const S = { x: -0.18, y: -0.45, z: 0 }, dir = { x: -Math.sin(a), y: Math.cos(a) };   // MediaPipe y is down
      const E = { x: S.x + dir.x * 0.28 + n(), y: S.y + dir.y * 0.28 + n(), z: n() };
      const W = { x: S.x + dir.x * 0.55 + n(), y: S.y + dir.y * 0.55 + n(), z: n() };
      const world = [], image = [];
      for (let i = 0; i < 33; i++) { world.push({ x: 0, y: 0, z: 0 }); image.push({ x: 0.5, y: 0.5, visibility: 1 }); }
      for (const [sh, el, wr, pi, ix, th] of [[11, 13, 15, 17, 19, 21], [12, 14, 16, 18, 20, 22]]) {
        world[sh] = S; world[el] = E; world[wr] = W; world[th] = W;
        world[pi] = { x: W.x, y: W.y + 0.02, z: 0.03 }; world[ix] = { x: W.x, y: W.y + 0.02, z: -0.03 };
      }
      return { world, image };
    },
    step: (data, sampleT, now, dt) => {
      const a = f.update(data?.image ?? null, data?.world ?? null, s, dt, now, sampleT).left;
      return v.copy(DOWN).applyQuaternion(a.q).angleTo(DOWN);
    },
  });
}

for (const fps of [60, 144]) {
  test(`the arms follow closely and evenly at ${fps} Hz`, async () => {
    const o = await arm(fps, armAngle);
    assert.ok(lag(o, fps) <= 120, `lag ${lag(o, fps)} ms`);
    assert.ok(stutter(o, fps) <= 0.3, `stutter ${stutter(o, fps).toFixed(3)}`);
  });
}

test('a still arm stays still', async () => {
  const o = await arm(60, () => 0.9);
  assert.ok(spreadOf(o, 0.9) * 57.3 < 0.62, `wobbles ${(spreadOf(o, 0.9) * 57.3).toFixed(3)}°`);
});
