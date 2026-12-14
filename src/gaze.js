// Gaze from MediaPipe's face points: where each iris sits between the two corners of its eye.
// The face landmarker returns 478 points; 468 and 473 are the iris centres.

// [corner on the image left, corner on the image right, iris centre] for each eye:
// the subject's own right eye, then their left one.
const EYES = [[33, 133, 468], [362, 263, 473]];

/**
 * How far the irises sit from the middle of the eyes, along each eye's corner-to-corner line:
 * 0 in the middle, +1 at the corner on the image right, -1 at the one on the left. Averaged over
 * both eyes. null without iris points.
 */
export function irisOffset(lm) {
  if (!lm || lm.length < 478) return null;
  let sum = 0;
  for (const [a, b, i] of EYES) {
    const A = lm[a], B = lm[b], I = lm[i];
    const dx = B.x - A.x, dy = B.y - A.y, len2 = dx * dx + dy * dy;
    if (!(len2 > 0)) return null;
    sum += (((I.x - A.x) * dx + (I.y - A.y) * dy) / len2) * 2 - 1;
  }
  return sum / EYES.length;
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
export function irisOffsets(lm) {
  if (!lm || lm.length < 478) return null;
  const [R, L] = EYES.map(([a, b, i]) => {
    const A = lm[a], B = lm[b], I = lm[i];
    const dx = B.x - A.x, dy = B.y - A.y, len2 = dx * dx + dy * dy;
    return len2 > 0 ? (((I.x - A.x) * dx + (I.y - A.y) * dy) / len2) * 2 - 1 : null;
  });
  return L === null || R === null ? null : { L, R };
}
