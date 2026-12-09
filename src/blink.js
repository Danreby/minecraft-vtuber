// Blink detection from MediaPipe's eyeBlink blendshape score (0 open … 1 closed).
//
// - threshold is a relative sensitivity: the eye counts as closed at
//   base + (1 - base) * threshold, where base is the person's own open-eye score
//   (recorded by Calibrate). People whose eyes read half-closed at rest stop blinking at random.
// - Looking down inflates the score, so the threshold rises with how far the head is
//   pitched below the calibrated neutral (pitchDelta < 0, radians).
// - Hysteresis: once closed, the eye only reopens HYSTERESIS below the threshold, so a
//   score hovering at the threshold doesn't flicker.

export const HYSTERESIS = 0.12;
const PITCH_GAIN = 0.6;
const MAX_THRESHOLD = 0.95;

export function effectiveThreshold({ threshold, base = 0, pitchDelta = 0 }) {
  const th = base + (1 - base) * threshold + Math.max(0, -pitchDelta) * PITCH_GAIN;
  return Math.min(MAX_THRESHOLD, th);
}

export class BlinkDetector {
  constructor() { this.closed = false; }

  reset() { this.closed = false; }

  /** score: eyeBlink blendshape; opts: { threshold, base, pitchDelta }. Returns true while closed. */
  update(score, opts) {
    const th = effectiveThreshold(opts);
    this.closed = this.closed ? score >= th - HYSTERESIS : score > th;
    return this.closed;
  }
}
