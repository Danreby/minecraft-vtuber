// Is the tracked body the streamer's? The body tracker follows whichever person it finds first (a
// friend behind you, a poster) and stays on them. The face tracker knows where your face is, so only
// a body whose nose lies in that face counts. While the wrong body is tracked, the tracker is asked
// for more bodies at once (see `wanted`), so yours can be picked out; alone again, back to one,
// because every extra body costs time.

const MARGIN = 0.5;           // the nose may be this far outside the face's box (in box sizes): turned heads
const GRACE_MS = 300;         // a body already known to be yours survives face glitches this long
const CONTINUE_MS = 1000;     // with no face, your body is only recognised if seen this recently
const STEP = 0.6;             // and if it moved less than this since (in shoulder widths)
const WRONG_SAMPLES = 3;      // this many samples without your body: look for more bodies
const MORE_MS = 3000;         // still not found after this long: look for one more
const ALONE_MS = 10000;       // nobody else for this long: back to one body
const MAX_BODIES = 3;

function noseInFace(image, face) {
  const n = image?.[0];
  if (!n) return false;
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
  for (const p of face) { if (p.x < x0) x0 = p.x; if (p.x > x1) x1 = p.x; if (p.y < y0) y0 = p.y; if (p.y > y1) y1 = p.y; }
  const mx = (x1 - x0) * MARGIN, my = (y1 - y0) * MARGIN;
  return n.x > x0 - mx && n.x < x1 + mx && n.y > y0 - my && n.y < y1 + my;
}

/** Nose and shoulders: where a body is, and how big. */
const place = (image) => {
  const n = image[0], l = image[11], r = image[12];
  return { x: (n.x + l.x + r.x) / 3, y: (n.y + l.y + r.y) / 3, size: Math.max(0.05, Math.hypot(l.x - r.x, l.y - r.y)) };
};

export class BodyOwner {
  constructor() { this.reset(); }

  reset() {
    this.wanted = 1;        // how many bodies the tracker should look for
    this.last = null;       // where your body was last
    this.lastT = -Infinity; // when it was last seen
    this.faceT = -Infinity; // when it last matched your face
    this.wrong = 0;
    this.askedT = 0; this.othersT = 0;
  }

  /**
   * bodies: [{ image, world }] from one frame; face: the face landmarks of the same frame, or null.
   * t: ms. strict off: take the first body, whoever it is. Returns your body or null.
   */
  pick(bodies, face, t, strict = true) {
    const list = (bodies || []).filter((b) => b?.image?.length && b.world);
    if (!strict) { this.reset(); return list[0] ?? null; }

    let mine = face?.length ? list.find((b) => noseInFace(b.image, face)) : null;
    if (mine) this.faceT = t;
    else if (this.last && t - this.lastT <= CONTINUE_MS && (!face?.length || t - this.faceT <= GRACE_MS)) {
      // No face (looking away, a hand in front) or a glitch of it: go on with the same body only.
      let best = STEP * this.last.size;
      for (const b of list) {
        const p = place(b.image), d = Math.hypot(p.x - this.last.x, p.y - this.last.y);
        if (d < best) { best = d; mine = b; }
      }
      if (mine && !face?.length) this.faceT = t;   // the grace counts from when a face says otherwise
    }
    if (mine) { this.last = place(mine.image); this.lastT = t; }

    if (list.length > 1 || (list.length && !mine)) this.othersT = t;
    this.wrong = list.length && !mine && face?.length ? this.wrong + 1 : 0;
    if (this.wrong >= WRONG_SAMPLES && this.wanted < MAX_BODIES && (this.wanted === 1 || t - this.askedT > MORE_MS)) {
      this.wanted++; this.askedT = t; this.wrong = 0;
    } else if (this.wanted > 1 && t - this.othersT > ALONE_MS) this.wanted = 1;
    return mine ?? null;
  }
}
