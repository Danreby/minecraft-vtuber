// Runs the body tracker rarely while no body part is in view, so the face gets the tracking budget.
// The body tracker costs about as much as the face; running it on every other frame for arms that
// aren't there was what held tracking below the webcam's rate.

export const IDLE_EVERY = 6;      // body check every 6th frame while idle: 5 a second at 30 fps
const IDLE_AFTER_MS = 1500;       // out of view this long counts as gone (not just a missed frame)

export class BodyPacer {
  constructor() { this.lastSeen = null; }

  /** now: ms; seen: any arm, leg or torso in view; every: the chosen rate. Returns the rate to use. */
  update(now, seen, every) {
    if (seen || this.lastSeen === null) { this.lastSeen = now; if (seen) return every; }
    return now - this.lastSeen > IDLE_AFTER_MS ? Math.max(every, IDLE_EVERY) : every;
  }
}
