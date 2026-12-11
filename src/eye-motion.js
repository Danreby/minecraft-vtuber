// Floating eyes: where the iris sits inside its eye and how far each upper eyelid is down.
// x: -1 (all the way left on screen) … 1 (right). y: -1 (up) … 1 (down). lid.L / lid.R: 0 open … 1 shut.
//
// The iris follows the sum of three things through a soft spring, so it glides and settles instead of
// jumping a pixel:
// - where you look (tracked gaze, both axes),
// - little glances of its own, so the eyes never look painted on (bigger when nothing is tracked),
// - a lead when the head moves: the eyes get there first, as real eyes do.
// Eyelids shut fast and open a little softer, drop a bit when looking down (as real lids follow the
// eye), and blink on their own when no face is tracked.

const OMEGA = 20;          // spring stiffness (rad/s): reaches a new target in under 0.2 s
const ZETA = 0.55;         // damping below 1: a small overshoot (~12%) that reads as soft, not mechanical
const LEAD_PER_RAD_S = 0.15;
const LID_CLOSE = 40;      // eyelid speed closing (1/s): a blink lands in ~60 ms
const LID_OPEN = 14;       // and opening (1/s): softer, so it reads as a blink and not a flicker
const LID_FOLLOWS_DOWN = 0.32;   // looking all the way down lowers the lids this much
const clamp = (v, a) => Math.max(-a, Math.min(a, v));

export class EyeMotion {
  /** rand: () => [0, 1) — injectable so tests are repeatable. */
  constructor(rand = Math.random) {
    this.rand = rand;
    this.reset();
  }

  reset() {
    this.x = 0; this.v = 0; this.y = 0; this.vy = 0; this.t = 0;
    this.glance = 0; this.glanceY = 0; this.glanceEnd = 0; this.nextGlance = null;
    this.lead = 0; this.leadY = 0; this.prevYaw = null; this.prevPitch = null;
    this.lid = { L: 0, R: 0 };
    this.blinkEnd = 0; this.nextBlink = null;
  }

  /**
   * dt: seconds since the last frame. target / targetY: tracked gaze, -1..1 (right / down positive).
   * tracked: is a face being followed? idle: 0..1 how much the eyes act on their own.
   * headYaw / headPitch: radians (positive turns to screen right / tilts down).
   * lidL / lidR: how closed the tracked eyes are, 0..1 (the avatar's own left / right).
   * Returns x (may overshoot ±1 slightly; the caller clamps it to the eye).
   */
  update(dt, { target = 0, targetY = 0, tracked = false, idle = 1, headYaw = 0, headPitch = 0, lidL = 0, lidR = 0 } = {}) {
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
        // Some glances go up or down too.
        this.glanceY = this.rand() < 0.45 ? (this.rand() < 0.5 ? -1 : 1) * amp * (0.5 + 0.5 * this.rand()) : 0;
      }
      if (this.t >= this.glanceEnd) { this.glance = 0; this.glanceY = 0; }
    } else { this.glance = 0; this.glanceY = 0; this.nextGlance = null; }

    // Lead the head: a turn or tilt sends the eyes that way first; they ease back when the head stops.
    const k = 1 - Math.exp(-dt * 12);
    const vel = (now, prev) => (prev === null || dt === 0 ? 0 : (now - prev) / dt);
    this.lead += (clamp(vel(headYaw, this.prevYaw) * LEAD_PER_RAD_S, 0.6) - this.lead) * k;
    this.leadY += (clamp(vel(headPitch, this.prevPitch) * LEAD_PER_RAD_S, 0.6) - this.leadY) * k;
    this.prevYaw = headYaw; this.prevPitch = headPitch;

    const goal = clamp((tracked ? target : 0) + this.glance + this.lead, 1);
    const goalY = clamp((tracked ? targetY : 0) + this.glanceY + this.leadY, 1);
    // Damped springs, in small steps so they stay stable at low frame rates.
    const n = Math.max(1, Math.ceil(dt / 0.005)), h = dt / n;
    for (let i = 0; i < n; i++) {
      this.v += (OMEGA * OMEGA * (goal - this.x) - 2 * ZETA * OMEGA * this.v) * h;
      this.x += this.v * h;
      this.vy += (OMEGA * OMEGA * (goalY - this.y) - 2 * ZETA * OMEGA * this.vy) * h;
      this.y += this.vy * h;
    }

    // Blinks of their own, only when no face is being followed (a tracked face blinks for itself).
    let selfBlink = 0;
    if (!tracked && idle > 0) {
      if (this.nextBlink === null) this.nextBlink = this.t + 1.5 + 3.5 * this.rand();
      if (this.t >= this.nextBlink) { this.blinkEnd = this.t + 0.1; this.nextBlink = this.t + 2 + 4 * this.rand(); }
      if (this.t < this.blinkEnd) selfBlink = 1;
    } else this.nextBlink = null;

    const follow = Math.max(0, Math.min(1, this.y)) * LID_FOLLOWS_DOWN;
    for (const [side, want] of [['L', lidL], ['R', lidR]]) {
      const g = Math.max(Math.min(1, Math.max(0, want)), selfBlink, follow);
      const rate = g > this.lid[side] ? LID_CLOSE : LID_OPEN;
      this.lid[side] += (g - this.lid[side]) * (1 - Math.exp(-dt * rate));
    }
    return this.x;
  }

  wait(tracked) { return tracked ? 1.5 + 3 * this.rand() : 1.5 + 2.5 * this.rand(); }
}
