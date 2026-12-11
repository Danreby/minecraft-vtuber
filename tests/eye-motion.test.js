// Floating irises: a soft spring towards where you look, little glances of their own, and a lead when the head turns.
const { test } = require('node:test');
const assert = require('node:assert');

/** Deterministic random numbers. */
function seeded(seed = 1) { return () => ((seed = (seed * 16807) % 2147483647) / 2147483647); }

async function run(seconds, input, opts = {}) {
  const { EyeMotion } = await import('../src/eye-motion.js');
  const m = new EyeMotion(seeded(7));
  const out = [];
  const dt = 1 / 60;
  for (let i = 0; i < seconds * 60; i++) out.push(m.update(dt, { idle: 1, ...(typeof input === 'function' ? input(i * dt) : input) }, opts));
  return out;
}

test('the iris glides to a new target, overshoots a little and settles', async () => {
  const x = await run(1.5, { target: 1, tracked: true, idle: 0 });
  assert.ok(x[0] < 0.3, `first frame jumped to ${x[0]}`);
  assert.ok(x.findIndex((v) => v > 0.9) < 0.3 * 60, 'too slow');
  const peak = Math.max(...x);
  assert.ok(peak > 1.02 && peak < 1.25, `overshoot ${peak}`);
  assert.ok(Math.abs(x.at(-1) - 1) < 0.03, `settled at ${x.at(-1)}`);
});

test('with nothing to follow, the eyes glance around on their own and come back', async () => {
  const x = await run(30, { target: 0, tracked: false });
  assert.ok(Math.max(...x.map(Math.abs)) > 0.4, 'never glanced');
  const resting = x.filter((v) => Math.abs(v) < 0.15).length / x.length;
  assert.ok(resting > 0.35, `rests only ${resting}`);
});

test('glances off and nothing to follow: the eyes stay still', async () => {
  const x = await run(10, { target: 0, tracked: false, idle: 0 });
  assert.ok(Math.max(...x.map(Math.abs)) < 1e-6);
});

test('while following you, its own glances stay small', async () => {
  const x = await run(30, { target: 0, tracked: true });
  const m = Math.max(...x.map(Math.abs));
  assert.ok(m > 0.03 && m < 0.35, `wander ${m}`);
});

test('the eyes lead a head turn', async () => {
  // Head turning to the right at 2 rad/s for half a second, eyes asked to look ahead.
  const x = await run(0.5, (t) => ({ target: 0, tracked: true, idle: 0, headYaw: t * 2 }));
  assert.ok(x.at(-1) > 0.1, `lead ${x.at(-1)}`);
  const back = await run(1.5, (t) => ({ target: 0, tracked: true, idle: 0, headYaw: Math.min(t, 0.5) * 2 }));
  assert.ok(Math.abs(back.at(-1)) < 0.05, 'stays aside after the head stopped');
});
