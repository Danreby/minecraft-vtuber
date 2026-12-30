// Built-in poses (wave, cheer, dance, ...): short gestures blended over tracking.
//
// Each pose is a function of the time since it started. It says where the hands, head and eyes should
// be; PosePlayer moves the avatar there with springs, so every part speeds up and settles softly, and
// switching poses carries on from wherever the body is.
// The result goes into the same pose stream as tracking, so OBS overlays show it too.
import * as THREE from 'three';

const V = (x, y, z) => new THREE.Vector3(x, y, z);
const TAU = Math.PI * 2;
const clamp01 = (x) => Math.min(1, Math.max(0, x));
const mix = (a, b, f) => a + (b - a) * f;
/** 0 before a, 1 after b, smooth in between. */
const ramp = (t, a, b) => { const x = clamp01((t - a) / (b - a)); return x * x * (3 - 2 * x); };
/** Up over [a, b], held, and back down over [c, d]. */
const hold = (t, a, b, c, d) => ramp(t, a, b) * (1 - ramp(t, c, d));
const sin = (t, hz, phase = 0) => Math.sin(TAU * (t * hz + phase));
const mod = (t, n) => ((t % n) + n) % n;
/** A hand target or elbow hint for the left arm, from the right arm's. */
const flip = (v) => [-v[0], v[1], v[2]];

// ---- Poses
// Space: Minecraft pixels from the hips (x: towards the character's left = screen right, y: up,
// z: towards the camera). Shoulders are at (∓6, 10, 0), the head spans y 12..20 and an arm reaches 10.
//
// The rule: one clear gesture with the arms and the head, played once. The hips and feet stay still;
// only the bow and the dance move the torso. The eyes carry the feeling; the mouth is left to your voice.
//
// at(t) returns any of:
//   right / left   { hand: [x, y, z], elbow: [x, y, z] }  where the hand goes, and which way the elbow points
//   body           { x, y, pitch, yaw, roll }  hips offset and torso turn: + leans forward / to screen right / to screen left
//   head           { pitch, yaw, roll }  added to the tracked head: + looks down / screen right / tilts screen left
//   lids 0..1 (1 = shut) or [left, right] for a wink, gaze [x, y] -1..1 (+ = screen right, down)
//   eyes { wide, happy, heart 0..1, slant -1..1 }  wide open / smiling shut (^ ^) / heart pupils / upper lids + worried, - determined
// free: the arms that give way to tracking (the other one acts out a pose only while the camera can't see it).
// still: how much of the tracked head movement to hold back (hands on the face need it).
// once: the pose ends by itself after this many seconds.
// short: one word. key: default keyboard key.
export const POSES = [
  { id: 'wave', short: 'Wave', label: 'Wave hello', key: '1', free: 'left', once: 2.3,
    at(t) {
      const swing = sin(t - 0.35, 1.7) * hold(t, 0.3, 0.55, 1.7, 2.2);
      return {
        right: { hand: [-10.2 + 2.8 * swing, 17 - 0.5 * swing * swing, 3], elbow: [-1, -0.7, -0.1] },
        head: { roll: 0.15 * ramp(t, 0.1, 0.5), pitch: -0.05, yaw: -0.06 },
        eyes: { wide: 0.5 * hold(t, 0.1, 0.3, 0.6, 0.75), happy: hold(t, 0.65, 0.8, 1.7, 1.85) },
      };
    } },

  { id: 'behindHead', short: 'Shocked', label: 'Shocked :O', key: '2', still: 0.5, once: 2.2,
    at(t) {
      const back = ramp(t, 0.05, 0.25);
      const hand = { hand: [-5.4, 14.9, 4.4], elbow: [-1, -0.75, 0] };
      return {
        right: hand, left: hand, mirror: true,
        head: { pitch: -0.14 * back, yaw: 0.07 * sin(t - 0.8, 1.1) * hold(t, 0.8, 1, 1.6, 2) },
        gaze: [0, 0], lids: hold(t, 1.05, 1.1, 1.13, 1.2) + hold(t, 1.3, 1.35, 1.38, 1.45),   // blinks twice: is this real?
        eyes: { wide: back, slant: 0.35 * back },
      };
    } },

  { id: 'cheer', short: 'Cheer', label: 'Cheer', key: '3', once: 2.1,
    at(t) {
      // Both fists up, one small pump.
      const pump = hold(t, 0.65, 0.82, 0.86, 1.08);
      const hand = { hand: [-9, 17.8 - 2.6 * pump, 1.8], elbow: [-1, -0.2, 0.3] };
      return {
        right: hand, left: hand, mirror: true,
        head: { pitch: -0.15 + 0.1 * pump, roll: 0.07 * ramp(t, 0.9, 1.2) },
        eyes: { wide: 0.7 * hold(t, 0.1, 0.25, 0.6, 0.7), happy: hold(t, 0.62, 0.75, 1.75, 1.9) },
      };
    } },

  { id: 'heart', short: 'Heart', label: 'Heart hands', key: '4', once: 2.8,
    at(t) {
      // Hands together at the chest, then offered once towards the camera.
      const give = hold(t, 0.7, 1, 1.9, 2.4);
      const hand = { hand: [-1.6, 8.2 + 0.5 * give, 6.8 + 1.7 * give], elbow: [-1, -0.55, 0.1] };
      return {
        right: hand, left: hand, mirror: true,
        head: { roll: -0.16 * ramp(t, 0.5, 1), pitch: 0.04 },
        gaze: [0, 0], eyes: { heart: give * (0.86 + 0.14 * sin(t - 1, 1.8)), wide: 0.3 * give },   // hearts, beating
      };
    } },

  { id: 'think', short: 'Think', label: 'Thinking (hand on chin)', key: '5', free: 'left', still: 0.6, once: 3.6,
    at(t) {
      const tap = hold(t, 1.1, 1.2, 1.25, 1.4) + hold(t, 1.5, 1.6, 1.65, 1.8);
      const got = ramp(t, 2.6, 2.85);   // an idea: eyes back to the camera, head up
      return {
        right: { hand: [-2.6, 11.2 - 0.8 * tap, 6.6 + 0.6 * tap], elbow: [-0.25, -1, 0.1] },
        left: { hand: [-0.6, 5.6, 4.8], elbow: [0.8, -1, 0.1] },   // folded across, under the elbow
        head: { pitch: -0.08 * (1 - got), yaw: 0.17 * (1 - got), roll: 0.11 * (1 - got) },
        gaze: [0.75 * (1 - got), -0.8 * (1 - got)], lids: [0.1 * (1 - got), 0.45 * (1 - got) * ramp(t, 0.3, 0.6)],
        eyes: { wide: 0.8 * got, slant: 0.3 * (1 - got) },
      };
    } },

  { id: 'facepalm', short: 'Facepalm', label: 'Facepalm', key: '6', free: 'left', still: 0.8, once: 2.6,
    at(t) {
      // The hand comes up, meets the face, and one slow "no".
      const peek = hold(t, 1.9, 2.05, 2.4, 2.6);   // one eye opens to see if it is over
      const hit = ramp(t, 0.2, 0.42), no = sin(t - 0.8, 0.75) * hold(t, 0.8, 1, 1.9, 2.3);
      return {
        right: { hand: [mix(-8, 0.5 + 0.6 * no, hit), mix(13.5, 14.8, hit), mix(6, 7.1, hit)], elbow: [-0.7, -1, 0.1] },
        head: { pitch: 0.18 * hit, yaw: 0.11 * no - 0.12 * hit, roll: 0.07 * hit },
        lids: [ramp(t, 0.18, 0.34) - 0.7 * peek, ramp(t, 0.18, 0.34)], gaze: [0, 0], eyes: { slant: 0.8 * hit },
      };
    } },

  { id: 'shrug', short: 'Shrug', label: 'Shrug', key: '7', still: 0.2, once: 1.9,
    at(t) {
      const u = hold(t, 0.02, 0.25, 1.35, 1.85);
      const hand = { hand: [mix(-8.6, -12.4, u), mix(3.4, 9.6, u), mix(4.2, 4.6, u)], elbow: [-0.25, -1, -0.5] };
      return {
        right: hand, left: hand, mirror: true,
        head: { roll: 0.22 * u, yaw: 0.1 * u, pitch: -0.03 * u },
        gaze: [-0.8 * u, -0.6 * u], eyes: { slant: 0.9 * u, wide: 0.35 * u },
      };
    } },

  { id: 'clap', short: 'Clap', label: 'Clap', key: '8', once: 2.6,
    at(t) {
      // Five claps, the head tilted and nodding a little with them. The springs soften fast moves, so
      // the hands aim past each other to really meet.
      const open = (0.5 + 0.5 * sin(t - 0.3, 2.3, 0.5)) * hold(t, 0.2, 0.35, 2.2, 2.45);
      const arm = (m) => ({ hand: [m * (0.7 + 5.6 * open), 8.8, 7.2], elbow: [m, -0.8, 0] });
      return {
        right: arm(-1), left: arm(1),
        head: { pitch: 0.05 - 0.06 * open, roll: 0.1 * ramp(t, 0.2, 0.7) },
        eyes: { wide: 0.45 * hold(t, 0.1, 0.3, 0.7, 0.85), happy: hold(t, 0.75, 0.9, 2.1, 2.25) },
      };
    } },

  { id: 'dab', short: 'Dab', label: 'Dab', key: '9', still: 0.9, once: 1.7,
    at(t) {
      const go = ramp(t, 0.18, 0.36);
      return {
        right: { hand: [mix(-5, -0.8, go), mix(8, 15.4, go), mix(6, 7, go)], elbow: [-1, mix(-1, 0.1, go), 0.2] },
        left: { hand: [mix(5, 14.1, go), mix(8, 15.8, go), mix(6, 0.8, go)], elbow: [0.3, -1, -0.3] },
        head: { pitch: 0.36 * go, yaw: -0.33 * go, roll: 0.16 * go },
        lids: go, eyes: { slant: -0.8 * go },
      };
    } },

  { id: 'dance', short: 'Dance', label: 'Dance', key: '0', still: 0.2, once: 4.6,
    at(t) {
      // Eight beats: the fists go up in turn and the head keeps time.
      const beat = Math.max(0, t - 0.3) * 1.9, s = Math.sin((Math.PI * beat) / 2) * hold(t, 0.3, 0.6, 4, 4.5);
      const arm = (m) => {
        const up = 0.5 - 0.5 * m * s;
        return { hand: [m * mix(6.8, 8.6, up), mix(7.4, 14.6, up), mix(6, 4, up)], elbow: [m, -0.6, 0] };
      };
      return {
        right: arm(-1), left: arm(1),
        body: { roll: 0.05 * s, yaw: 0.09 * s },
        head: { roll: -0.13 * s, pitch: 0.05 * Math.cos(Math.PI * beat) },
        gaze: [0.8 * s, -0.35 * Math.abs(s)],   // the eyes follow the fist that is up
        eyes: { wide: 0.3, happy: hold(t, 2.45, 2.6, 4, 4.15) },
      };
    } },

  { id: 'flex', short: 'Flex', label: 'Flex (biceps)', key: '-', still: 0.2, once: 2.8,
    at(t) {
      // Both arms up, one squeeze, a proud look at the right one, a wink.
      const squeeze = hold(t, 0.6, 0.8, 1.2, 1.5), look = hold(t, 0.9, 1.2, 2.1, 2.5);
      const hand = { hand: [-10.2 + 1.6 * squeeze, 16.2 + 0.4 * squeeze, 1.6], elbow: [-1, -0.15, 0] };
      return {
        right: hand, left: hand, mirror: true,
        head: { yaw: -0.4 * look, pitch: -0.06, roll: 0.07 * look },
        gaze: [-0.9 * look, 0], lids: [0.2 * squeeze + hold(t, 2.3, 2.38, 2.6, 2.7), 0.2 * squeeze],
        eyes: { slant: -0.9 * ramp(t, 0.2, 0.5) },
      };
    } },

  { id: 'bow', short: 'Bow', label: 'Bow', key: '=', still: 0.6, once: 2.6,
    at(t) {
      const down = hold(t, 0.35, 0.9, 1.5, 2.2);
      return {
        right: { hand: [-1.8, 7.6, 5.4], elbow: [-1, -0.5, -0.1] },   // on the chest
        left: { hand: [8, 0.8, -0.5], elbow: [0.3, 0.3, -1] },
        body: { pitch: 0.5 * down },
        head: { pitch: 0.24 * down },
        lids: hold(t, 0.4, 0.6, 1.6, 1.85), eyes: { happy: hold(t, 1.95, 2.1, 2.4, 2.55) },
      };
    } },
];

/** "Já volto": asleep on its feet until you are back. Not one of the listed poses: it has its own button. */
export const AWAY = { id: 'away', short: 'Away', label: 'Away', still: 1,
  at(t) {
    // Slow breaths; the head sinks, and every so often it starts and sinks again.
    const breath = sin(t, 0.22), start = hold(mod(t, 9), 8.2, 8.35, 8.5, 9);
    return {
      body: { y: -0.5 + 0.12 * breath, pitch: 0.09 + 0.02 * breath },
      head: { pitch: 0.42 * ramp(t, 0.2, 1.6) + 0.04 * breath - 0.2 * start, roll: 0.12 * ramp(t, 0.4, 2) },
      lids: 1,
    };
  } };

// ---- From hand and foot targets to joints
const DOWN = V(0, -1, 0), X_AXIS = V(1, 0, 0);
const ARM = 10, SHOULDER = { right: V(-6, 10, 0), left: V(6, 10, 0) };
const _u = V(0, 0, 0), _f = V(0, 0, 0), _x = V(0, 0, 0), _y = V(0, 0, 0), _z = V(0, 0, 0), _d = V(0, 0, 0), _p = V(0, 0, 0);
const _m = new THREE.Matrix4(), _inv = new THREE.Quaternion();

/**
 * Arm directions that put the hand at `hand` (or as near as it reaches), the elbow pointing towards
 * `elbow`. upperLen: shoulder to elbow. Writes upper (shoulder -> elbow) and fore (elbow -> hand).
 */
export function reach(hand, elbow, shoulder, upperLen, upper, fore) {
  const foreLen = ARM - upperLen;
  _d.fromArray(hand).sub(shoulder);
  // Never quite straight: a straight arm has no elbow direction, so it would spin.
  const len = Math.min(ARM * 0.985, Math.max(Math.abs(foreLen - upperLen) + 0.3, _d.length()));
  _d.normalize();
  _p.fromArray(elbow).addScaledVector(_d, -_p.dot(_d));
  if (_p.lengthSq() < 1e-6) _p.set(0, 0, -1).addScaledVector(_d, _d.z);
  _p.normalize();
  const along = (upperLen ** 2 + len ** 2 - foreLen ** 2) / (2 * len);
  upper.copy(_d).multiplyScalar(along).addScaledVector(_p, Math.sqrt(Math.max(0, upperLen ** 2 - along ** 2)));
  fore.copy(_d).multiplyScalar(len).sub(upper).normalize();
  upper.normalize();
}

/**
 * Upper-arm rotation q and elbow rotation qe (as arms.js makes them) that point the arm along
 * upper, then the forearm along fore. Without elbows the one-piece arm points at the hand.
 */
export function aim(upper, fore, elbows, q, qe, upperLen = 3.5) {
  _u.copy(upper).normalize(); _f.copy(fore).normalize();
  if (!elbows) {
    q.setFromUnitVectors(DOWN, _x.copy(_u).multiplyScalar(upperLen).addScaledVector(_f, ARM - upperLen).normalize());
    qe.identity();
    return;
  }
  // The upper arm's front faces the way the elbow bends; a straight arm faces forwards.
  _z.copy(_f).addScaledVector(_u, -_f.dot(_u));
  if (_z.lengthSq() < 1e-6) _z.set(0, 0, 1).addScaledVector(_u, -_u.z);
  if (_z.lengthSq() < 1e-6) _z.set(1, 0, 0);
  _z.normalize();
  _y.copy(_u).negate();
  _x.crossVectors(_y, _z).normalize();
  _z.crossVectors(_x, _y);
  q.setFromRotationMatrix(_m.makeBasis(_x, _y, _z));
  qe.setFromUnitVectors(DOWN, _f.applyQuaternion(_inv.copy(q).invert()));
}

const LEG = 12, STANCE = 0.5;
/** Leg rotation q and knee rotation qk that keep the foot planted while the hips move by (x, y); in the air the knees tuck. */
export function plantLeg(side, x, y, q, qk) {
  const tuck = Math.max(0, y) * 0.35;
  const fx = (side === 'left' ? STANCE : -STANCE) - (y > 0 ? x * Math.max(0, 1 - y) : x), fy = -LEG - Math.min(0, y) + tuck;
  _d.set(fx, fy, 0);
  const bend = Math.acos(Math.min(1, Math.max(0.3, _d.length() / LEG)));   // thigh and shin are equally long
  q.setFromUnitVectors(DOWN, _d.normalize()).multiply(_inv.setFromAxisAngle(X_AXIS, -bend));
  qk.setFromAxisAngle(X_AXIS, 2 * bend);
}

// ---- Springs
const STEP = 1 / 120;
/** Damped spring for a number. w: stiffness (rad/s); z < 1 goes a little past the target. */
export class Spring {
  constructor(w, z, x = 0) { this.w = w; this.z = z; this.x = x; this.v = 0; }
  set(x) { this.x = x; this.v = 0; }
  step(target, dt) {
    for (let left = dt; left > 1e-6; left -= STEP) {   // small steps: the same motion at any frame rate
      const h = Math.min(left, STEP);
      this.v += (this.w * this.w * (target - this.x) - 2 * this.z * this.w * this.v) * h;
      this.x += this.v * h;
    }
    return this.x;
  }
}

const _err = new THREE.Quaternion(), _spin = new THREE.Quaternion(), _axis = V(0, 0, 0);
/** The same for a rotation: turns towards the target the short way round. */
export class RotationSpring {
  constructor(w, z) { this.w = w; this.z = z; this.q = new THREE.Quaternion(); this.v = V(0, 0, 0); }
  set(q) { this.q.copy(q); this.v.set(0, 0, 0); }
  step(target, dt) {
    for (let left = dt; left > 1e-6; left -= STEP) {
      const h = Math.min(left, STEP);
      _err.copy(target).multiply(_inv.copy(this.q).invert());
      if (_err.w < 0) _err.set(-_err.x, -_err.y, -_err.z, -_err.w);
      const s = Math.hypot(_err.x, _err.y, _err.z), angle = 2 * Math.atan2(s, _err.w);
      _axis.set(_err.x, _err.y, _err.z).multiplyScalar(s > 1e-9 ? angle / s : 0);
      this.v.multiplyScalar(1 - 2 * this.z * this.w * h).addScaledVector(_axis, this.w * this.w * h);
      const turn = this.v.length() * h;
      if (turn > 1e-9) this.q.premultiply(_spin.setFromAxisAngle(_axis.copy(this.v).normalize(), turn)).normalize();
    }
    return this.q;
  }
}

// ---- Playing a pose over the tracked one
const FADE_IN = 0.28, FADE_OUT = 0.65;   // seconds
const _q = new THREE.Quaternion(), _qe = new THREE.Quaternion(), _torso = new THREE.Quaternion(), _e = new THREE.Euler(0, 0, 0, 'YXZ');
const REST_ELBOW = new THREE.Quaternion().setFromAxisAngle(X_AXIS, -0.17), REST = new THREE.Quaternion();
const _upper = V(0, 0, 0), _fore = V(0, 0, 0);
const SIDES = ['left', 'right'];

export class PosePlayer {
  constructor() {
    this.active = null;   // id of the pose that's on
    this.def = null;      // the pose being shown (kept while it fades out)
    this.t = 0;           // seconds since it started
    this.k = 0;           // how far it has faded in, before easing
    // The upper arms lead, and the forearms and head trail a little behind.
    const arm = () => ({ q: new RotationSpring(19, 0.8), qe: new RotationSpring(17, 0.72) });
    this.arms = { left: arm(), right: arm() };
    this.body = { x: new Spring(15, 0.7), y: new Spring(26, 0.62), pitch: new Spring(12, 0.9), yaw: new Spring(12, 0.85), roll: new Spring(12, 0.85) };
    this.head = { pitch: new Spring(14, 0.75), yaw: new Spring(12, 0.8), roll: new Spring(11, 0.7) };
    this.lids = { L: new Spring(30, 1), R: new Spring(30, 1) };
    this.eyes = { wide: new Spring(26, 0.65), happy: new Spring(30, 1), heart: new Spring(24, 0.6), slant: new Spring(24, 0.9) };
    this.gaze = { x: new Spring(22, 0.8), y: new Spring(22, 0.8) };
    const joint = (k) => ({ q: new THREE.Quaternion(), [k]: new THREE.Quaternion(), w: 0, seen: false });
    this.out = {
      left: joint('qe'), right: joint('qe'), legs: { left: joint('qk'), right: joint('qk') },
      body: { x: 0, y: 0, yaw: 0, pitch: 0, q: new THREE.Quaternion() },
    };
  }

  /** Turn a pose on, or off if it's already on. Returns the pose that's now on (or null). */
  toggle(id) {
    return this.set(this.active === id ? null : id);
  }

  /** Play this pose from its start, or let go of the current one (null). Returns the pose that's now on. */
  set(id) {
    const def = id === AWAY.id ? AWAY : POSES.find((p) => p.id === id);
    this.active = def ? id : null;
    if (def) { this.def = def; this.t = 0; }
    return this.active;
  }

  /**
   * The tracked pose with the pose that's on blended over it. dt: seconds since the last call.
   * Returns a copy: the tracked pose object is the filter's own state.
   */
  apply(tracked, settings, dt) {
    if (!this.def) return tracked;
    if (this.k <= 0) this.start(tracked);
    this.t += dt;
    if (this.active && this.def.once && this.t >= this.def.once) this.active = null;   // the caller can see it ended
    const def = this.def, on = !!this.active;
    const f = on ? def.at(this.t) : {};
    this.k = clamp01(this.k + (on ? dt / FADE_IN : -dt / FADE_OUT));
    if (this.k <= 0) { this.def = null; return tracked; }
    const k = ramp(this.k, 0, 1);
    const pose = { ...tracked, arms: { ...tracked.arms }, legs: { ...tracked.legs } };

    // Hips and torso
    const b = this.body, fb = f.body || {}, o = this.out.body;
    for (const key of Object.keys(b)) b[key].step(fb[key] || 0, dt);
    o.x = b.x.x * k; o.y = b.y.x * k;
    o.q.setFromEuler(_e.set(b.pitch.x * k, b.yaw.x * k, b.roll.x * k));

    // Head: on top of the tracked one, which some poses hold still.
    const h = this.head, fh = f.head || {}, keep = 1 - (def.still || 0) * k;
    for (const key of Object.keys(h)) h[key].step(fh[key] || 0, dt);
    o.yaw = tracked.headYaw * (keep - 1) + h.yaw.x * k; o.pitch = (tracked.headPitch || 0) * (keep - 1) + h.pitch.x * k;
    pose.headYaw = tracked.headYaw + o.yaw;
    pose.headPitch = (tracked.headPitch || 0) + o.pitch;
    pose.headRoll = tracked.headRoll * keep + h.roll.x * k;
    pose.body = o;

    // Arms. Springs run relative to the torso; the pose stream has them relative to the avatar.
    _torso.copy(REST);
    if (tracked.torso?.q && tracked.torso.w > 0.001) _torso.slerp(tracked.torso.q, tracked.torso.w);
    _torso.multiply(o.q);
    const elbows = settings.model.elbows, upperLen = Math.min(8.5, Math.max(1, (settings.model.elbowRow ?? 5) - 1.5));
    for (const side of SIDES) {
      const s = this.arms[side], tr = tracked.arms?.[side] || { w: 0, seen: false };
      const want = on && (f[side] || null);
      if (want) {
        const flipped = side === 'left' && f.mirror;
        reach(flipped ? flip(want.hand) : want.hand, flipped ? flip(want.elbow) : want.elbow, SHOULDER[side], upperLen, _upper, _fore);
        aim(_upper, _fore, elbows, _q, _qe, upperLen);
      } else if (tr.w > 0.01) { _q.copy(_torso).invert().multiply(tr.q); _qe.copy(tr.qe); }   // let go: back to your arm
      else { _q.copy(REST); _qe.copy(REST_ELBOW); }                                              // or to the side
      s.q.step(_q, dt); s.qe.step(_qe, dt);
      // An arm the pose can do without stays yours while the camera sees it.
      const w = def.free === side ? k * (1 - tr.w) : k, out = this.out[side];
      const share = w / (w + tr.w * (1 - w) || 1);
      out.q.copy(_torso).multiply(s.q.q);
      out.qe.copy(s.qe.q);
      if (share < 1) { out.q.copy(_q.copy(tr.q).slerp(out.q, share)); out.qe.copy(_q.copy(tr.qe).slerp(out.qe, share)); }
      out.w = tr.w + (1 - tr.w) * w;
      out.seen = tr.seen;
      pose.arms[side] = out;
    }

    // Legs: the feet stay where they are while the hips move. With still hips, they stay yours.
    const lk = k * clamp01(Math.hypot(o.x, o.y) / 0.3);
    for (const side of SIDES) {
      const tr = tracked.legs?.[side] || { w: 0, seen: false }, out = this.out.legs[side];
      plantLeg(side, o.x, o.y, out.q, out.qk);
      const share = lk / (lk + tr.w * (1 - lk) || 1);
      if (share < 1 && tr.q) { out.q.copy(_q.copy(tr.q).slerp(out.q, share)); out.qk.copy(_q.copy(tr.qk).slerp(out.qk, share)); }
      out.w = tr.w + (1 - tr.w) * lk;
      out.seen = tr.seen;
      pose.legs[side] = out;
    }

    // Eyes
    const eyes = pose.eyes = {}, fe = f.eyes || {};
    for (const key of Object.keys(this.eyes)) eyes[key] = this.eyes[key].step(fe[key] || 0, dt) * k;
    for (const [i, s] of ['L', 'R'].entries()) {
      const lid = clamp01(this.lids[s].step((Array.isArray(f.lids) ? f.lids[i] : f.lids) || 0, dt)) * k;
      pose['lid' + s] = Math.max(tracked['lid' + s] ?? (tracked['blink' + s] ? 1 : 0), lid);
      if (Math.max(lid, eyes.happy) > 0.6) pose['blink' + s] = true;   // skins without moving eyelids
    }
    const gx = this.gaze.x.step(f.gaze?.[0] || 0, dt), gy = this.gaze.y.step(f.gaze?.[1] || 0, dt);
    if (f.gaze) {
      pose.gazeX = mix(tracked.gazeX || 0, gx, k); pose.gazeY = mix(tracked.gazeY || 0, gy, k);
      if (!tracked.eyesTracked) {   // eyesTracked makes the model look where we say, and stops its own blinks
        pose.eyesTracked = true;
        if (mod(this.t, 3.7) > 3.58) pose.lidL = pose.lidR = 1;
      }
    }
    return pose;
  }

  /** Start from where the body is now: the springs take over without a jump. */
  start(tracked) {
    _torso.copy(REST);
    if (tracked.torso?.q && tracked.torso.w > 0.001) _torso.slerp(tracked.torso.q, tracked.torso.w);
    for (const side of SIDES) {
      const s = this.arms[side], tr = tracked.arms?.[side];
      if (tr?.w > 0.01) { s.q.set(_q.copy(_torso).invert().multiply(tr.q)); s.qe.set(tr.qe); }
      else { s.q.set(REST); s.qe.set(REST_ELBOW); }
    }
    for (const s of [...Object.values(this.body), ...Object.values(this.head), ...Object.values(this.lids), ...Object.values(this.eyes), ...Object.values(this.gaze)]) s.set(0);
  }
}
