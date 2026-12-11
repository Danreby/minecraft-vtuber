// Floating irises: where the iris sits inside its eye, from -1 (all the way left on screen) to 1 (right).
// Three things add up, and a soft spring follows their sum so the iris glides and settles instead of
// jumping a pixel:
// - where you look (tracked gaze),
// - little glances of its own, so the eyes never look painted on (bigger when nothing is tracked),
// - a lead when the head turns: eyes get there first, as real eyes do.

const OMEGA = 20;          // spring stiffness (rad/s): reaches a new target in under 0.2 s
const ZETA = 0.55;         // damping below 1: a small overshoot (~12%) that reads as soft, not mechanical
const LEAD_PER_RAD_S = 0.15;
const clamp = (v, a) => Math.max(-a, Math.min(a, v));

export class EyeMotion {
  /** rand: () => [0, 1) — injectable so tests are repeatable. */
  constructor(rand = Math.random) {
    this.rand = rand;
    this.reset();
  }

  reset() {
    this.x = 0; this.v = 0; this.t = 0;
    this.glance = 0; this.glanceEnd = 0; this.nextGlance = null;
    this.lead = 0; this.prevYaw = null;
  }

  /**
   * dt: seconds since the last frame. target: tracked gaze -1..1. tracked: is a face being followed?
   * idle: 0..1 how much the eyes glance on their own. headYaw: radians (positive turns to screen right).
   * Returns the iris position (may overshoot ±1 slightly; the caller clamps it to the eye).
   */
  update(dt, { target = 0, tracked = false, idle = 1, headYaw = 0 } = {}) {
    dt = Math.min(Math.max(dt || 0, 0), 0.1);
    this.t += dt;

    // Glances: wait a while, look somewhere for a moment, come back.
    if (idle > 0) {
      if (this.nextGlance === null) this.nextGlance = this.t + this.wait(tracked);
      if (this.t >= this.nextGlance) {
        const amp = (tracked ? 0.25 : 0.85) * idle;
        this.glance = (this.rand() < 0.5 ? -1 : 1) * amp * (0.4 + 0.6 * this.rand());
        this.glanceEnd = this.t + (tracked ? 0.25 + 0.4 * this.rand() : 0.6 + this.rand());
        this.nextGlance = this.glanceEnd + this.wait(tracked);
      }
      if (this.t >= this.glanceEnd) this.glance = 0;
    } else { this.glance = 0; this.nextGlance = null; }

    // Lead the head: a turn to the right sends the eyes right first; they ease back when the head stops.
    const yawVel = this.prevYaw === null || dt === 0 ? 0 : (headYaw - this.prevYaw) / dt;
    this.prevYaw = headYaw;
    this.lead += (clamp(yawVel * LEAD_PER_RAD_S, 0.6) - this.lead) * (1 - Math.exp(-dt * 12));

    const goal = clamp((tracked ? target : 0) + this.glance + this.lead, 1);
    // Damped spring, in small steps so it stays stable at low frame rates.
    const n = Math.max(1, Math.ceil(dt / 0.005)), h = dt / n;
    for (let i = 0; i < n; i++) {
      this.v += (OMEGA * OMEGA * (goal - this.x) - 2 * ZETA * OMEGA * this.v) * h;
      this.x += this.v * h;
    }
    return this.x;
  }

  wait(tracked) { return tracked ? 1.5 + 3 * this.rand() : 1.5 + 2.5 * this.rand(); }
}
