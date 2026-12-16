// Open or closed hand, from MediaPipe's 21 hand landmarks, and which side of the
// model each detected hand belongs to.
import { personSideFor } from './arms.js';

const FINGERS = [[5, 8], [9, 12], [13, 16], [17, 20]];   // [knuckle (MCP), fingertip]; thumb left out
const MARGIN = 0.25;   // hysteresis: opens again only above threshold + MARGIN
const HOLD_S = 0.4;    // keep the last state this long when the hand leaves the picture
const WRIST = { left: 15, right: 16 };   // pose landmarks of the person's wrists

const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y, (a.z || 0) - (b.z || 0));

/** About 1.8–2 for an open hand, about 1 for a fist. */
export function openness(lm) {
  let sum = 0;
  for (const [mcp, tip] of FINGERS) sum += dist(lm[tip], lm[0]) / Math.max(1e-6, dist(lm[mcp], lm[0]));
  return sum / FINGERS.length;
}

/** Open/closed with hysteresis, holding the last state briefly when the hand is lost. */
export class HandGate {
  constructor() { this.reset(); }
  reset() { this.closed = false; this.lastSeen = -Infinity; }
  /** open: openness() or null when no hand was seen. t: seconds. Returns true while closed. */
  update(open, t, threshold) {
    if (open === null || open === undefined) {
      if (t - this.lastSeen > HOLD_S) this.closed = false;
      return this.closed;
    }
    this.lastSeen = t;
    if (this.closed) { if (open > threshold + MARGIN) this.closed = false; }
    else if (open < threshold) this.closed = true;
    return this.closed;
  }
}

const centre = (lm) => {
  let x = 0, y = 0;
  for (const p of lm) { x += p.x; y += p.y; }
  return { x: x / lm.length, y: y / lm.length };
};

/**
 * Is this one of the streamer's hands? When both of their wrists are clearly in view, a hand far from
 * both belongs to someone else.
 */
export function isOwnHand(lm, poseImage, minVisibility) {
  const wrists = Object.values(WRIST).map((i) => poseImage?.[i]);
  if (!wrists.every((w) => w && (w.visibility ?? 1) >= minVisibility && (w.presence ?? 1) >= 0.5)) return true;   // can't tell
  const size = Math.max(0.05, Math.hypot(lm[9].x - lm[0].x, lm[9].y - lm[0].y));   // wrist to middle knuckle
  return wrists.some((w) => Math.hypot(w.x - lm[0].x, w.y - lm[0].y) < size * 2.5);
}

/** The model side ('left' | 'right') a detected hand belongs to. */
export function handSide(lm, poseImage, { mirror, minVisibility }) {
  const wrist = lm[0];
  let person = null, best = Infinity;
  for (const p of ['left', 'right']) {
    const w = poseImage?.[WRIST[p]];
    if (!w || (w.visibility ?? 1) < minVisibility) continue;
    const d = Math.hypot(w.x - wrist.x, w.y - wrist.y);
    if (d < best) { best = d; person = p; }
  }
  // No usable wrist: in the raw (unmirrored) camera image the person's left hand is on the right.
  if (!person) person = centre(lm).x > 0.5 ? 'left' : 'right';
  return personSideFor(person, mirror);   // same swap both ways
}

/** Turns the detector's hands into { left: { closed, seen }, right: { closed, seen } } for the model. */
export class HandTracker {
  constructor() {
    this.gates = { left: new HandGate(), right: new HandGate() };
    this.state = { left: { closed: false, seen: false }, right: { closed: false, seen: false } };
  }
  reset() { this.gates.left.reset(); this.gates.right.reset(); }

  /** hands: [{ landmarks, score }] or null. t: seconds. */
  update(hands, poseImage, settings, t) {
    const opts = { mirror: settings.tracking.mirror, minVisibility: settings.arms.minVisibility };
    const found = { left: null, right: null };
    const list = (hands || []).filter((h) => h?.landmarks?.length && isOwnHand(h.landmarks, poseImage, opts.minVisibility));
    for (const h of list) {
      let side = handSide(h.landmarks, poseImage, opts);
      if (found[side]) {
        // Both hands matched one side (e.g. only one wrist is visible). Two hands are never on the
        // same side: the one nearer that side's half of the camera image keeps it.
        const other = side === 'left' ? 'right' : 'left';
        const towards = (x) => (personSideFor(side, opts.mirror) === 'left' ? x : -x);   // raw image: person's left is on the right
        if (towards(centre(h.landmarks).x) > towards(centre(found[side].landmarks).x)) { found[other] = found[side]; found[side] = h; }
        else side = other;
      }
      if (!found[side]) found[side] = h;
    }
    for (const side of ['left', 'right']) {
      const h = found[side];
      const closed = this.gates[side].update(h ? openness(h.landmarks) : null, t, settings.items.handThreshold);
      this.state[side] = { closed, seen: !!h };
    }
    return this.state;
  }
}
