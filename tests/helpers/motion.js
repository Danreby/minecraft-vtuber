// Simulated tracking for smoothness tests: samples at a camera rate, arriving late and unevenly,
// drawn at a display rate. lag(): how far behind the true motion the avatar is (ms).
// stutter(): frame-to-frame changes in speed relative to the motion's own speed (0 = perfectly even).

function rng(seed) { return () => ((seed = (seed * 16807) % 2147483647) / 2147483647); }
const gauss = (r) => Math.sqrt(-2 * Math.log(r() + 1e-12)) * Math.cos(2 * Math.PI * r());

/**
 * sample(t, r, gauss) -> tracker data for a capture at t seconds. step(data, sampleT, now, dt) -> value
 * drawn this frame. Samples arrive latency..latency+spread ms after capture.
 */
function simulate({ hz, fps, seconds = 8, latency = 20, spread = 25, seed = 3, sample, step, truth }) {
  const r = rng(seed), samples = [];
  for (let t = 0; t < seconds * 1000; t += 1000 / hz) samples.push({ t, arrive: t + latency + spread * r(), data: sample(t / 1000, r, gauss) });
  const out = []; let i = 0, cur = null, last = 0;
  for (let now = 0; now < seconds * 1000; now += 1000 / fps) {
    while (i < samples.length && samples[i].arrive <= now) cur = samples[i++];
    out.push({ y: step(cur?.data ?? null, cur?.t, now, (now - last) / 1000 || 1 / fps), truth: truth(now / 1000) });
    last = now;
  }
  return out.slice(fps);   // skip the first second
}

function lag(out, fps) {
  let best = 0, bestE = Infinity;
  for (let k = 0; k < fps * 0.5; k++) {
    let e = 0;
    for (let i = k; i < out.length; i++) e += (out[i].y - out[i - k].truth) ** 2;
    if (e < bestE) { bestE = e; best = k; }
  }
  return best * 1000 / fps;
}

function stutter(out, fps) {
  const rms = (a) => Math.sqrt(a.reduce((s, x) => s + x * x, 0) / a.length);
  const vel = (k) => out.map((o, i) => (i ? (o[k] - out[i - 1][k]) * fps : 0)).slice(1);
  const d = (a) => a.slice(1).map((x, i) => x - a[i]);
  return rms(d(vel('y'))) / rms(vel('truth'));
}

const spreadOf = (out, at) => Math.sqrt(out.reduce((s, o) => s + (o.y - at) ** 2, 0) / out.length);

module.exports = { simulate, lag, stutter, spreadOf };
