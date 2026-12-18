// Gaze from MediaPipe's face points: where each iris sits between the two corners of its eye.
// The face landmarker returns 478 points; 468 and 473 are the iris centres.

// [corner on the image left, corner on the image right, iris centre] for each eye:
// the subject's own right eye, then their left one.
const EYES = [[33, 133, 468], [362, 263, 473]];

/**
 * Each eye's iris against its two corners. aspect: the camera image's width / height. MediaPipe gives
 * x as a fraction of the width and y of the height, so both are put in the same units first; otherwise
 * a tilted head (the corner line no longer flat) bends the reading. Per eye:
 * - x: along the corner-to-corner line, 0 in the middle, +1 at the corner on the image right;
 * - y: across it, as a fraction of the eye's width, + below the line (image y points down);
 * - w: the eye's width on the image, to trust a foreshortened eye (head turned away) less.
 * null without iris points.
 */
export function eyeReadings(lm, aspect = 1) {
  if (!lm || lm.length < 478) return null;
  const k = Number.isFinite(aspect) && aspect > 0 ? aspect : 1;
  const out = [];
  for (const [a, b, i] of EYES) {
    const A = lm[a], B = lm[b], I = lm[i];
    const dx = (B.x - A.x) * k, dy = B.y - A.y, len2 = dx * dx + dy * dy;
    if (!(len2 > 0)) return null;
    const ix = (I.x - A.x) * k, iy = I.y - A.y;
    out.push({ x: ((ix * dx + iy * dy) / len2) * 2 - 1, y: (dx * iy - dy * ix) / len2, w: Math.sqrt(len2) });
  }
  return out;
}

/** The two eyes together, the wider (nearer, less foreshortened) eye counting more. */
function weighted(eyes, key) {
  const wR = eyes[0].w ** 2, wL = eyes[1].w ** 2;
  return (eyes[0][key] * wR + eyes[1][key] * wL) / (wR + wL);
}

/**
 * How far the irises sit from the middle of the eyes, along each eye's corner-to-corner line:
 * 0 in the middle, +1 at the corner on the image right, -1 at the one on the left. Both eyes,
 * weighted by how squarely the camera sees each. null without iris points.
 */
export function irisOffset(lm, aspect = 1) {
  const e = eyeReadings(lm, aspect);
  return e ? weighted(e, 'x') : null;
}

/** How far the irises sit below their eyes' corner lines (fraction of the eye's width), both eyes weighted. null without iris points. */
export function irisDrop(lm, aspect = 1) {
  const e = eyeReadings(lm, aspect);
  return e ? weighted(e, 'y') : null;
}

/** Turns the gaze into -1 (left), 0 (ahead) or 1 (right) with hysteresis, so the eyes don't flicker. */
export class GazeGate {
  constructor() { this.state = 0; }
  reset() { this.state = 0; }
  /** value: gaze, already centred and scaled; threshold: how far it must go to look aside. */
  update(value, threshold) {
    const back = threshold * 0.6;   // must come back this far inside to look ahead again
    if (value > threshold) this.state = 1;
    else if (value < -threshold) this.state = -1;
    else if (Math.abs(value) < back) this.state = 0;
    return this.state;
  }
}

/** The same for each eye alone: { L, R } (the subject's own left / right eye), or null. For one-eye tracking. */
export function irisOffsets(lm, aspect = 1) {
  const e = eyeReadings(lm, aspect);
  return e ? { R: e[0].x, L: e[1].x } : null;
}
