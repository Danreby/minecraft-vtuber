// The worker watchdog pauses while the worker loads a model (that stalls it for seconds).
// Pose and hand models load independently, so each load is tracked on its own; a load that
// never answers stops pausing after MAX_MS, so a hung worker still falls back.
const MAX_MS = 60000;

export class LoadPause {
  constructor() { this.loads = new Map(); }
  begin(kind, now) { this.loads.set(kind, now); }
  end(kind) { this.loads.delete(kind); }
  clear() { this.loads.clear(); }
  active(now) {
    for (const t of this.loads.values()) if (now - t <= MAX_MS) return true;
    return false;
  }
}
