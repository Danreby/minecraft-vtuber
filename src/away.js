// "Já volto": the avatar falls asleep by itself when you leave the camera, and wakes when you return.
const BACK = 800;   // ms your face has to be back for, so someone walking past doesn't wake it

export class AwayWatch {
  constructor() { this.reset(); }
  reset() { this.missing = null; this.back = null; this.auto = false; this.was = false; }

  /**
   * tracking: the camera is on. seen: it sees a face. away: the avatar is asleep. after: seconds, 0 = never.
   * Returns 'sleep', 'wake' or null. It only wakes an avatar it put to sleep.
   */
  update(now, { tracking, seen, away, after }) {
    if (!away) {
      this.auto = false;
      if (this.was) this.missing = null;   // woken by hand: the wait starts over
    }
    this.was = away;
    if (!tracking) { this.missing = this.back = null; return null; }
    if (seen) {
      this.missing = null;
      this.back ??= now;
      if (away && this.auto && now - this.back >= BACK) { this.auto = false; return 'wake'; }
      return null;
    }
    this.back = null;
    this.missing ??= now;
    if (after > 0 && !away && now - this.missing >= after * 1000) { this.auto = true; return 'sleep'; }
    return null;
  }
}
