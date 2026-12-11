// A hand in front of the face: the face tracker keeps answering, but with a twisted, made-up face
// (the head snaps aside, eyes "blink", the mouth opens). The body tracker still knows where the
// hands are, so compare the hands with the face and hold the head while one covers it.

// Body landmarks of each hand: wrist, pinky, index, thumb (subject's left, right).
const HANDS = [[15, 17, 19, 21], [16, 18, 20, 22]];
const MIN_VIS = 0.35;     // hand points the body tracker is less sure of than this are ignored
const INNER = 0.15;       // the face box is shrunk this much on each side: eyes, nose, mouth
const ON = 0.18, OFF = 0.08, OFF_HOLD_MS = 250;

/**
 * How much of the face (its inner box, 0..1) the hands cover, from face landmarks and body landmarks
 * in the same normalised image coordinates.
 */
export function handOverFace(face, body) {
  if (!face?.length || !body?.length) return 0;
  let x0 = 1, x1 = 0, y0 = 1, y1 = 0;
  for (const p of face) { if (p.x < x0) x0 = p.x; if (p.x > x1) x1 = p.x; if (p.y < y0) y0 = p.y; if (p.y > y1) y1 = p.y; }
  const w = x1 - x0, h = y1 - y0;
  if (!(w > 0 && h > 0)) return 0;
  const fx0 = x0 + w * INNER, fx1 = x1 - w * INNER, fy0 = y0 + h * INNER, fy1 = y1 - h * INNER;
  const area = (fx1 - fx0) * (fy1 - fy0);
  let covered = 0;
  for (const idx of HANDS) {
    const pts = idx.map((i) => body[i]).filter((p) => p && (p.visibility ?? 1) >= MIN_VIS);
    if (pts.length < 2) continue;
    let hx0 = 1, hx1 = 0, hy0 = 1, hy1 = 0;
    for (const p of pts) { if (p.x < hx0) hx0 = p.x; if (p.x > hx1) hx1 = p.x; if (p.y < hy0) hy0 = p.y; if (p.y > hy1) hy1 = p.y; }
    // The four points only outline the knuckles and wrist: grow the box to a whole hand, about a
    // third of a face wide.
    const pad = Math.max(w * 0.12, (Math.max(hx1 - hx0, hy1 - hy0)) * 0.35);
    hx0 -= pad; hx1 += pad; hy0 -= pad; hy1 += pad;
    const ix = Math.min(fx1, hx1) - Math.max(fx0, hx0), iy = Math.min(fy1, hy1) - Math.max(fy0, hy0);
    if (ix > 0 && iy > 0) covered += (ix * iy) / area;
  }
  return Math.min(1, covered);
}

/** Covered or not, with hysteresis: on at once, off once the hand has stayed away a moment. */
export class OcclusionGate {
  constructor() { this.on = false; this.clearSince = null; }
  reset() { this.on = false; this.clearSince = null; }
  update(cover, now) {
    if (cover > ON) { this.on = true; this.clearSince = null; }
    else if (this.on && cover < OFF) {
      if (this.clearSince === null) this.clearSince = now;
      if (now - this.clearSince >= OFF_HOLD_MS) this.on = false;
    } else this.clearSince = null;
    return this.on;
  }
}
