// Jitter buffer for the OBS overlay. Poses come over the WebSocket unevenly (and only ~30 a second
// while the app is minimised), so drawing the newest one each frame shows small steps. Instead the
// overlay draws a little behind real time, at a moment between two received poses, and blends them.
//
// Timing uses the control page's clock (pose.t, ms). offset maps it to ours: the smallest
// "arrival - sent" seen recently, i.e. the delivery with the least delay. delay is how far behind we
// draw: the sender's interval plus the worst recent lateness, so the next pose is usually there.

const KEEP = 40;            // poses kept for interpolation and the timing estimates
const MIN_DELAY = 25, MAX_DELAY = 150, START_DELAY = 50;   // ms
const GROW = 1, SHRINK = 0.25;   // ms per pose: delay and offset change slowly, so no visible jumps
const QUAT_KEYS = new Set(['q', 'qe', 'qk']);
const STEPPED_KEYS = new Set(['mouthLevel', 'gaze']);   // whole levels (face textures): switch, never blend

export class PoseBuffer {
  constructor() { this.reset(); }

  reset() {
    this.poses = [];        // { t, at, pose }, oldest first
    this.offset = null;     // ms: local time - sender time, for the fastest delivery
    this.delay = START_DELAY;
  }

  /** pose: a message from packPose(). now: local time (performance.now()) when it arrived. */
  push(pose, now) {
    const t = pose.t;
    if (!Number.isFinite(t)) { this.reset(); this.raw = pose; return; }   // older control page: no times
    this.raw = null;
    const last = this.poses[this.poses.length - 1];
    if (last && t < last.t - 500) this.reset();   // control page reloaded: its clock started over
    if (last && t <= last.t && this.poses.length) { if (t === last.t) last.pose = pose; return; }   // out of order
    this.poses.push({ t, at: now, pose });
    if (this.poses.length > KEEP) this.poses.shift();

    const offsets = this.poses.map((p) => p.at - p.t);
    const target = Math.min(...offsets);
    this.offset = this.offset === null ? target : this.offset + clamp(target - this.offset, -GROW, SHRINK);
    if (this.poses.length >= 3) {
      const n = this.poses.length;
      const gap = (this.poses[n - 1].t - this.poses[0].t) / (n - 1);
      const late = Math.max(...offsets) - target;
      const want = clamp(gap + late + 4, MIN_DELAY, MAX_DELAY);
      this.delay += clamp(want - this.delay, -SHRINK, GROW);
    }
  }

  /** The pose to draw at local time now, or null before the first one arrives. */
  sample(now) {
    if (this.raw) return this.raw;
    const list = this.poses;
    if (!list.length) return null;
    const at = now - this.offset - this.delay;   // the sender's time we draw
    if (at <= list[0].t) return list[0].pose;
    const last = list[list.length - 1];
    if (at >= last.t) return last.pose;          // stream stalled: hold, don't guess
    let i = list.length - 2;
    while (list[i].t > at) i--;
    const a = list[i], b = list[i + 1];
    return blend(a.pose, b.pose, (at - a.t) / (b.t - a.t));
  }
}

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

function blend(a, b, f, key) {
  const pick = f < 0.5 ? a : b;
  if (a === null || b === null || a === undefined || b === undefined) return pick;
  if (typeof b === 'number' && typeof a === 'number') return STEPPED_KEYS.has(key) ? pick : a + (b - a) * f;
  if (Array.isArray(b)) return QUAT_KEYS.has(key) && b.length === 4 && Array.isArray(a) && a.length === 4 ? slerp(a, b, f) : pick;
  if (typeof b === 'object' && typeof a === 'object') {
    const out = {};
    for (const k of Object.keys(b)) out[k] = k in a ? blend(a[k], b[k], f, k) : b[k];
    return out;
  }
  return pick;   // booleans, strings
}

/** Quaternions as [x, y, z, w], along the shortest path. */
function slerp(a, b, f) {
  let [bx, by, bz, bw] = b;
  let cos = a[0] * bx + a[1] * by + a[2] * bz + a[3] * bw;
  if (cos < 0) { cos = -cos; bx = -bx; by = -by; bz = -bz; bw = -bw; }
  let ka = 1 - f, kb = f;
  if (cos < 0.9995) {
    const th = Math.acos(cos), s = Math.sin(th);
    ka = Math.sin((1 - f) * th) / s;
    kb = Math.sin(f * th) / s;
  }
  const q = [a[0] * ka + bx * kb, a[1] * ka + by * kb, a[2] * ka + bz * kb, a[3] * ka + bw * kb];
  const len = Math.hypot(...q) || 1;
  return q.map((v) => v / len);
}
