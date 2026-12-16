// Which arms are really in view? The body model always answers with two whole arms, also for ones that
// are hidden, cut off or not there. This decides, sample by sample, what may move the avatar.

// Visibility alone isn't enough: the model gives even a made-up arm a fair visibility, so its presence
// score counts too. Measured at the wrist on rendered people: arms in view 0.74+ visible and 0.84+
// present, hidden ones up to 0.70 and 0.86 (lite model). Starting therefore takes more than going on.
const MIN_PRESENCE = 0.5, START_VIS = 0.12, START_PRESENCE = 0.7;
// A hand that is clearly there vouches for its elbow, which is often just below the picture.
const SURE_PRESENCE = 0.75, VOUCHED_PRESENCE = 0.3;
// Visibility is low for a hand seen edge-on or on the hip, but then its presence and its elbow are certain.
const CERTAIN_PRESENCE = 0.9, CERTAIN_ELBOW_VIS = 0.75, EASE_VIS = 0.1;
// With the hand out of the picture, an elbow this certain keeps the upper arm going.
const ELBOW_VIS = 0.8, ELBOW_PRESENCE = 0.7;
const EDGE = 0.15;             // the model places joints up to about this far outside the picture well
const CONFIRM = 3;             // samples in a row before an arm counts
const HOLD_MS = 250;           // keep the arm through bad samples for this long
const STALE_MS = 1500;         // no new sample at all for this long: the tracker has stopped
const LIMB_MIN = 0.08, LIMB_MAX = 0.5, LIMB_RATIO = 2.8;   // metres; longest upper arm : forearm or the other way
const SAME_ARM = 0.09;         // metres: both elbows and both wrists this close are one arm seen twice
const MAX_SPEED = 7, JUMP_BASE = 0.15;   // m/s and m: a joint that moved further since the last sample jumped
const JUMP_AGREE = 0.2;        // metres: two jumped samples this close together were a real move

const apart = (a, b) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
const minus = (a, b) => ({ x: a.x - b.x, y: a.y - b.y, z: a.z - b.z });
const vis = (p) => p?.visibility ?? 0;
const presence = (p) => p?.presence ?? 1;   // older models don't report it
const near = (p, edge) => !!p && p.x > -edge && p.x < 1 + edge && p.y > -edge && p.y < 1 + edge;

/** Is this point in the picture and really there? For the hand points. */
export const pointOk = (p, minVis) => near(p, 0.02) && vis(p) >= minVis && presence(p) >= MIN_PRESENCE;

class Gate {
  constructor() { this.reset(); }

  reset() {
    this.seen = false;        // tracked: drives the avatar
    this.candidate = false;   // looks like an arm, not confirmed yet
    this.ok = false;          // the latest sample can be used
    this.partial = false;     // only the upper arm of it: the hand is out of view
    this.streak = 0;          // good samples in a row
    this.goodT = -Infinity;   // ms: when the last good sample was taken
    this.at = null;           // its end point, from the shoulder
    this.odd = null;          // the end point of a sample dropped as a jump
  }

  /** found: 'arm', 'upper' or null; end: the end point from the shoulder, metres; t: ms. */
  sample(found, end, t) {
    if (found === 'upper' && !this.seen) found = null;   // goes on with an arm, never starts one
    this.candidate = !!found;
    const switched = !!found && this.at && this.partial !== (found === 'upper');   // another joint: not comparable
    let ok = !!found;
    if (ok) {
      const jumped = this.at && !switched && apart(this.at, end) > JUMP_BASE + MAX_SPEED * Math.max(0, t - this.goodT) / 1000;
      if (jumped && !(this.odd && apart(this.odd, end) < JUMP_AGREE)) { this.odd = end; ok = false; }
      else { this.at = end; this.odd = null; this.goodT = t; this.partial = found === 'upper'; }
    } else this.odd = null;
    this.ok = ok;
    this.streak = ok ? this.streak + 1 : 0;
    this.seen = this.seen ? ok || t - this.goodT <= HOLD_MS : this.streak >= CONFIRM;
    if (!this.seen && !this.candidate) this.reset();
  }

  /** No body in the latest sample. */
  none(now) {
    this.candidate = this.ok = false; this.streak = 0;
    if (now - this.goodT > HOLD_MS) this.reset();
  }
}

export class ArmGate {
  constructor() { this.left = new Gate(); this.right = new Gate(); this.lastT = -Infinity; }
  reset() { this.left.reset(); this.right.reset(); this.lastT = -Infinity; }

  /**
   * One new body sample. joints: { left, right } of landmark numbers { shoulder, elbow, wrist, end };
   * end is the joint the arm must reach.
   */
  sample(image, world, joints, minVisibility, t) {
    this.lastT = t;
    const found = {}, sure = {};
    for (const side of ['left', 'right']) {
      const { shoulder, elbow, wrist, end } = joints[side], keep = this[side].seen;
      const S = image[shoulder], E = image[elbow], H = image[end];
      const upper = apart(world[shoulder], world[elbow]), fore = apart(world[elbow], world[wrist]);
      const body = vis(S) >= minVisibility && presence(S) >= MIN_PRESENCE && vis(E) >= minVisibility;
      const certain = presence(H) >= CERTAIN_PRESENCE && vis(E) >= CERTAIN_ELBOW_VIS && H.presence !== undefined;
      const endOk = near(H, EDGE)
        && vis(H) >= (certain ? minVisibility - EASE_VIS : Math.min(0.95, minVisibility + (keep ? 0 : START_VIS)))
        && presence(H) >= (keep ? MIN_PRESENCE : START_PRESENCE);
      const elbowOk = presence(E) >= (end !== elbow && near(H, 0.05) && presence(H) >= SURE_PRESENCE ? VOUCHED_PRESENCE : MIN_PRESENCE);
      const shape = Math.min(upper, fore) >= LIMB_MIN && Math.max(upper, fore) <= LIMB_MAX && Math.max(upper / fore, fore / upper) <= LIMB_RATIO;
      sure[side] = Math.min(vis(E), presence(E), vis(H), presence(H));
      found[side] = body && elbowOk && endOk && shape ? 'arm'
        : body && keep && near(E, 0) && vis(E) >= ELBOW_VIS && presence(E) >= ELBOW_PRESENCE && upper >= LIMB_MIN && upper <= LIMB_MAX ? 'upper' : null;
    }
    // One arm seen as both: the side the model is less sure of gives way.
    if (found.left && found.right && apart(world[joints.left.elbow], world[joints.right.elbow]) < SAME_ARM
      && apart(world[joints.left.wrist], world[joints.right.wrist]) < SAME_ARM) found[sure.left >= sure.right ? 'right' : 'left'] = null;

    for (const side of ['left', 'right']) {
      const { shoulder, elbow, end } = joints[side];
      this[side].sample(found[side], minus(world[found[side] === 'upper' ? elbow : end], world[shoulder]), t);
    }
  }

  /** Between samples. body: whether the latest sample had a body at all. */
  idle(body, now) {
    for (const g of [this.left, this.right]) {
      if (!body) g.none(now);
      else if (now - this.lastT > STALE_MS) g.reset();
    }
  }
}
