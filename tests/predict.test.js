// Head prediction: the filters that remove jitter also make the head lag. Projecting the filtered
// head a little ahead along its speed cuts that lag, without adding jitter at rest.
const { test } = require('node:test');
const assert = require('node:assert');

async function setup(predict) {
  const { PoseFilter } = await import('../src/tracking.js');
  const { DEFAULTS } = await import('../src/settings.js');
  const s = DEFAULTS();
  s.tracking.predict = predict;
  s.tracking.mirror = false;
  return { f: new PoseFilter(), s };
}

/** Runs 60 Hz frames over a yaw curve measured at 30 Hz. Returns [{ t, truth, out }]. */
async function run(predict, yawAt, seconds, noise = () => 0) {
  const { f, s } = await setup(predict);
  const k = s.tracking.headSensitivity;
  const out = [];
  let seq = 0, raw = null;
  for (let i = 0; i <= seconds * 60; i++) {
    const now = 1000 + i * (1000 / 60);
    if (i % 2 === 0) {   // a new measurement every other frame (30 fps tracking)
      seq++;
      raw = { yaw: yawAt(now / 1000) + noise(seq), pitch: 0, roll: 0, x: 0, blinkL: 0, blinkR: 0, jaw: 0 };
    }
    const p = f.update(raw, s, 1 / 60, now, seq);
    out.push({ t: now / 1000, truth: yawAt(now / 1000) * k, out: p.headYaw });
  }
  return out;
}

const turn = (t) => Math.min(0.5, Math.max(0, (t - 1.2) * 1.2));   // 1.2 rad/s turn, then stop at 0.5 rad

test('prediction cuts the lag of a steady head turn at least in half', async () => {
  const lag = (rows) => {
    const mid = rows.filter((r) => r.t > 1.4 && r.t < 1.55);
    return mid.reduce((s, r) => s + (r.truth - r.out), 0) / mid.length;
  };
  const off = lag(await run(0, turn, 2)), on = lag(await run(0.5, turn, 2));
  assert.ok(off > 0, `no lag to fix? ${off}`);
  assert.ok(on <= off / 2, `lag ${on.toFixed(4)} rad with prediction vs ${off.toFixed(4)} without`);
});

test('prediction barely overshoots when the head stops', async () => {
  const rows = await run(0.5, turn, 3);
  const final = rows[rows.length - 1].truth;
  const peak = Math.max(...rows.map((r) => r.out));
  assert.ok(peak - final < 0.04, `overshoot ${(peak - final).toFixed(4)} rad`);
  assert.ok(Math.abs(rows[rows.length - 1].out - final) < 0.01);
});

test('prediction adds no jitter to a head at rest', async () => {
  // Deterministic measurement noise of about ±0.6°.
  const noise = (n) => Math.sin(n * 12.9898) * 0.01;
  const jitter = (rows) => {
    const r = rows.filter((x) => x.t > 2).map((x) => x.out);
    return r.slice(1).reduce((s, v, i) => s + Math.abs(v - r[i]), 0) / (r.length - 1);
  };
  const off = jitter(await run(0, () => 0.2, 4, noise)), on = jitter(await run(0.5, () => 0.2, 4, noise));
  assert.ok(on <= off * 1.1 + 1e-6, `jitter ${on.toExponential(2)} with prediction vs ${off.toExponential(2)}`);
});

test('without the setting (older saved settings) nothing is predicted', async () => {
  const a = await run(undefined, turn, 2), b = await run(0, turn, 2);
  assert.deepStrictEqual(a.map((r) => r.out), b.map((r) => r.out));
});

test('when the face is lost mid-turn, the head holds where it was, not where it was heading', async () => {
  const { f, s } = await setup(1);
  s.tracking.returnAfter = 0;   // hold forever
  const k = s.tracking.headSensitivity;
  let seq = 0, raw = null, lostAt = null, p;
  for (let i = 0; i <= 240; i++) {
    const now = 1000 + i * (1000 / 60), t = now / 1000;
    if (t < 1.45) { if (i % 2 === 0) { seq++; raw = { yaw: turn(t), pitch: 0, roll: 0, x: 0, blinkL: 0, blinkR: 0 }; } }
    else { if (lostAt === null) lostAt = turn(t); raw = null; }
    p = f.update(raw, s, 1 / 60, now, seq);
  }
  // The filters lag a little, so it may hold slightly short of the last real position, never past it.
  assert.ok(p.headYaw <= lostAt * k + 0.01 && p.headYaw > lostAt * k - 0.12, `held at ${p.headYaw.toFixed(3)}, face was last at ${(lostAt * k).toFixed(3)}`);
});
