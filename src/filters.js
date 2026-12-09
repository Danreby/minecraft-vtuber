// One Euro Filter (Casiez, Roussel & Vogel, CHI 2012): a low-pass filter whose cutoff
// rises with speed. Still signals get smoothed hard (no jitter), fast movements get
// smoothed little (no lag). minCutoff (Hz) sets the smoothing at rest, beta how quickly
// it lets go as the signal speeds up.

const lowPassAlpha = (cutoff, dt) => {
  const tau = 1 / (2 * Math.PI * cutoff);
  return 1 / (1 + tau / dt);
};

export class OneEuro {
  constructor({ minCutoff = 1, beta = 0, dCutoff = 1 } = {}) {
    this.set({ minCutoff, beta, dCutoff });
    this.reset();
  }

  set({ minCutoff = this.minCutoff, beta = this.beta, dCutoff = this.dCutoff } = {}) {
    this.minCutoff = minCutoff; this.beta = beta; this.dCutoff = dCutoff;
    return this;
  }

  reset() { this.x = null; this.dx = 0; this.t = null; }

  /** x: new sample; t: its time in seconds. */
  filter(x, t) {
    if (this.x === null) { this.x = x; this.t = t; this.dx = 0; return x; }
    const dt = t - this.t;
    if (!(dt > 0)) return this.x;
    this.t = t;
    const dx = (x - this.x) / dt;
    this.dx += lowPassAlpha(this.dCutoff, dt) * (dx - this.dx);
    const cutoff = this.minCutoff + this.beta * Math.abs(this.dx);
    this.x += lowPassAlpha(cutoff, dt) * (x - this.x);
    return this.x;
  }
}

/** Three One Euro filters for a 3D point. params.zScale scales z's minCutoff (depth is the noisiest axis). */
export class OneEuroVec3 {
  constructor(params = {}) {
    this.fx = new OneEuro(); this.fy = new OneEuro(); this.fz = new OneEuro();
    this.out = { x: 0, y: 0, z: 0 };
    this.set(params);
  }

  set({ minCutoff = 1, beta = 0, dCutoff = 1, zScale = 1 } = {}) {
    this.fx.set({ minCutoff, beta, dCutoff });
    this.fy.set({ minCutoff, beta, dCutoff });
    this.fz.set({ minCutoff: minCutoff * zScale, beta, dCutoff });
    return this;
  }

  reset() { this.fx.reset(); this.fy.reset(); this.fz.reset(); }

  /** Returns a reused object: copy it if you need to keep it. */
  filter(v, t) {
    this.out.x = this.fx.filter(v.x, t);
    this.out.y = this.fy.filter(v.y, t);
    this.out.z = this.fz.filter(v.z, t);
    return this.out;
  }
}

/** UI "stability" 0..1 -> minCutoff in Hz, log scale from 4 (loose) to 0.3 (very steady). */
export const stabilityToMinCutoff = (s) => {
  const k = Math.max(0, Math.min(1, s));
  return Math.exp(Math.log(4) + (Math.log(0.3) - Math.log(4)) * k);
};

/** UI "response" 0..1 -> beta, linear from 0 to 1.5. */
export const responseToBeta = (r) => Math.max(0, Math.min(1, r)) * 1.5;
