const { test } = require('node:test');
const assert = require('node:assert');

const load = () => import('../src/filters.js');

// Deterministic pseudo-random noise so the test never flakes.
function rng(seed = 1) { return () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; }; }

test('a noisy constant converges without jitter', async () => {
  const { OneEuro } = await load();
  const f = new OneEuro({ minCutoff: 0.5, beta: 0 });
  const r = rng(7), out = [];
  for (let i = 0; i < 90; i++) out.push(f.filter(1 + (r() * 2 - 1) * 0.05, i / 30));
  const last = out.slice(-30), mean = last.reduce((a, b) => a + b) / 30;
  const sd = Math.sqrt(last.reduce((a, b) => a + (b - mean) ** 2, 0) / 30);
  assert.ok(sd < 0.01, `sd ${sd}`);
});

function stepAt150ms(params) {
  return load().then(({ OneEuro }) => {
    const f = new OneEuro(params);
    let t = 0, y = 0;
    for (; t < 1; t += 1 / 30) f.filter(0, t);
    const t0 = t;
    for (; t <= t0 + 0.15 + 1e-9; t += 1 / 30) y = f.filter(1, t);
    return y;
  });
}

test('with beta a step is followed quickly', async () => {
  const y = await stepAt150ms({ minCutoff: 0.5, beta: 1.5 });
  assert.ok(y > 0.9, `y ${y}`);
});

test('without beta the same step lags more', async () => {
  const fast = await stepAt150ms({ minCutoff: 0.5, beta: 1.5 });
  const slow = await stepAt150ms({ minCutoff: 0.5, beta: 0 });
  assert.ok(slow < fast, `slow ${slow} fast ${fast}`);
});

test('the first sample passes straight through', async () => {
  const { OneEuro } = await load();
  assert.strictEqual(new OneEuro().filter(7, 0), 7);
});

test('a repeated timestamp returns the last value', async () => {
  const { OneEuro } = await load();
  const f = new OneEuro({ minCutoff: 1 });
  f.filter(0, 0);
  const a = f.filter(1, 0.1);
  assert.strictEqual(f.filter(5, 0.1), a);
});

test('reset forgets the history', async () => {
  const { OneEuro } = await load();
  const f = new OneEuro({ minCutoff: 0.1 });
  f.filter(0, 0); f.filter(0, 0.1);
  f.reset();
  assert.strictEqual(f.filter(3, 0.2), 3);
});

test('OneEuroVec3 filters each axis and smooths z harder', async () => {
  const { OneEuroVec3 } = await load();
  const f = new OneEuroVec3({ minCutoff: 1, beta: 0, zScale: 0.25 });
  f.filter({ x: 0, y: 0, z: 0 }, 0);
  const v = f.filter({ x: 1, y: 1, z: 1 }, 1 / 30);
  assert.ok(v.x > 0 && v.x < 1);
  assert.strictEqual(v.x, v.y);
  assert.ok(v.z < v.x, `z ${v.z} x ${v.x}`);
});

test('setting mappings', async () => {
  const { stabilityToMinCutoff, responseToBeta } = await load();
  assert.ok(Math.abs(stabilityToMinCutoff(0) - 4) < 1e-9);
  assert.ok(Math.abs(stabilityToMinCutoff(1) - 0.3) < 1e-9);
  const mid = stabilityToMinCutoff(0.5);
  assert.ok(mid < 4 && mid > 0.3);
  assert.strictEqual(responseToBeta(0), 0);
  assert.strictEqual(responseToBeta(1), 1.5);
});
