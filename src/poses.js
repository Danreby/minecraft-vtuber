// Built-in poses (wave, cheer, dance, ...): short full-body animations blended over tracking.
//
// Each pose is a function of the time since it started. It says where the hands, hips, torso, head
// and eyes should be; PosePlayer moves the avatar there with springs, so every part speeds up, goes a
// little past and settles, and switching poses carries on from wherever the body is.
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
// at(t) returns any of:
//   right / left   { hand: [x, y, z], elbow: [x, y, z] }  where the hand goes, and which way the elbow points
//   body           { x, y, pitch, yaw, roll }  hips offset (y > 0 leaves the ground, y < 0 bends the
//                  knees; the feet stay planted) and torso turn: + leans forward / to screen right / to screen left
//   head           { pitch, yaw, roll }  added to the tracked head: + looks down / screen right / tilts screen left
//   mouth 0..2, lids 0..1 (1 = shut), gaze [x, y] -1..1 (+ = screen right, down)
// free: the arms that give way to tracking (the other one acts out a pose only while the camera can't see it).
// still: how much of the tracked head movement to hold back (hands on the face need it).
// once: the pose ends by itself after this many seconds.
// short: one word. key: default keyboard key.
export const POSES = [
  { id: 'wave', short: 'Wave', label: 'Wave hello', key: '1', free: 'left',
    at(t) {
      // Bursts of quick waves with a lazier one in between.
      const s = sin(t, 1.9, -0.1), amp = 0.62 + 0.38 * sin(t, 0.32, 0.2);
      return {
        right: { hand: [-10 + 3.2 * s * amp, 17.2 - 0.9 * s * s, 3], elbow: [-1, -0.7, -0.1] },
        left: { hand: [8.2, 2.6, 2], elbow: [1, 0.1, -0.7] },   // on the hip
        body: { x: 0.7 + 0.25 * s, y: -0.35 + 0.25 * Math.abs(s), roll: -0.07 - 0.03 * s * amp, yaw: 0.1 },
        head: { roll: 0.16 + 0.05 * sin(t, 0.95), pitch: -0.05, yaw: -0.08 },
        mouth: hold(t, 0.15, 0.2, 0.75, 0.8) > 0.5 ? 1 : 0,
      };
    } },

  { id: 'behindHead', short: 'Shocked', label: 'Shocked :O', key: '2', still: 0.5,
    at(t) {
      // A start: jump back, hands to the cheeks, then trembling that calms down and comes back.
      const jump = Math.sin(Math.PI * clamp01((t - 0.12) / 0.34));
      const fear = Math.max(Math.exp(-Math.max(0, t - 0.4) * 1.6), 0.28 + 0.22 * sin(t, 0.4));
      const shake = sin(t, 7.3) * fear;
      const hand = { hand: [-5.4, 14.9 + 0.3 * sin(t, 0.8), 4.4], elbow: [-1, -0.75, 0] };
      return {
        right: hand, left: hand, mirror: true,
        body: { x: 0.18 * shake, y: 3.2 * jump - 0.9 * ramp(t, 0.45, 0.7), pitch: -0.16 + 0.05 * sin(t, 0.4), roll: 0.015 * shake },
        head: { pitch: -0.1, yaw: 0.05 * shake + 0.12 * sin(t, 0.27) * ramp(t, 1, 2), roll: 0.03 * shake },
        mouth: t > 0.12 ? 2 : 0, gaze: [0.5 * sin(t, 0.27) * ramp(t, 1, 2), 0],
      };
    } },

  { id: 'cheer', short: 'Cheer', label: 'Cheer (jumping)', key: '3',
    at(t) {
      // Crouch, jump with both fists, land; every other jump is a small one.
      const T = 0.66, n = Math.floor(t / T), u = mod(t, T) / T, big = n % 2 ? 0.55 : 1;
      const air = clamp01((u - 0.34) / 0.6), up = 4 * air * (1 - air) * big;
      const crouch = Math.sin(Math.PI * clamp01(u / 0.34));
      const twist = (Math.floor(n / 2) % 2 ? -1 : 1) * 0.16;
      const hand = { hand: [-8.6 - 0.7 * up, 16 + 2.9 * up - 2.6 * crouch, 2.2 - 1.2 * up], elbow: [-1, -0.2, 0.3] };
      return {
        right: hand, left: hand, mirror: true,
        body: { y: 3.8 * up - 1.9 * crouch, pitch: 0.16 * crouch - 0.08 * up, yaw: twist, roll: twist * 0.3 },
        head: { pitch: 0.12 * crouch - 0.2 * up, yaw: -twist * 0.5, roll: twist * 0.5 },
        mouth: up > 0.3 ? 2 : 1, lids: up > 0.5 ? 0.35 : 0,
      };
    } },

  { id: 'heart', short: 'Heart', label: 'Heart hands', key: '4',
    at(t) {
      // Hands together in front of the chest, pushed forwards twice per heartbeat, swaying side to side.
      const b = mod(t, 1.15), beat = Math.exp(-(((b - 0.3) / 0.09) ** 2)) + 0.7 * Math.exp(-(((b - 0.58) / 0.1) ** 2));
      const s = sin(t, 0.435);
      const hand = { hand: [-2 - 0.3 * beat, 8.2 + 0.5 * beat, 7.4 + 1.1 * beat], elbow: [-1, -0.55, 0.1] };
      return {
        right: hand, left: hand, mirror: true,
        body: { x: 1.1 * s, y: -0.4 - 0.3 * s * s + 0.35 * beat, roll: -0.07 * s, yaw: 0.06 * s, pitch: 0.03 - 0.03 * beat },
        head: { roll: -0.14 * s, pitch: 0.05 - 0.05 * beat, yaw: 0.05 * s },
        mouth: 0, lids: hold(mod(t, 4.6), 1.4, 1.55, 2.5, 2.7),
      };
    } },

  { id: 'think', short: 'Think', label: 'Thinking (hand on chin)', key: '5', free: 'left', still: 0.6,
    at(t) {
      // Looks up one way, then the other, and taps the chin now and then.
      const c = mod(t, 5.6), side = mix(1, -1, hold(c, 2.5, 3.1, 5.1, 5.6));
      const tap = hold(c, 1.1, 1.2, 2, 2.1) * Math.max(0, sin(t, 3.2));
      return {
        right: { hand: [-2.6, 11.2 - 0.9 * tap, 6.6 + 0.7 * tap], elbow: [-0.25, -1, 0.1] },
        left: { hand: [-0.6, 5.6, 4.8], elbow: [0.8, -1, 0.1] },   // folded across, under the elbow
        body: { x: -0.8 * side, y: -0.3 + 0.12 * sin(t, 0.3), roll: 0.05 * side, yaw: 0.1 * side, pitch: 0.03 },
        head: { pitch: -0.08 + 0.03 * tap, yaw: 0.2 * side, roll: 0.1 * side },
        gaze: [0.75 * side, -0.8], lids: 0.15,
      };
    } },

  { id: 'facepalm', short: 'Facepalm', label: 'Facepalm', key: '6', free: 'left', still: 0.8,
    at(t) {
      // Wind up, smack, the head gives way, then a slow "no" and a sigh.
      const hit = ramp(t, 0.24, 0.4), jolt = t > 0.4 ? Math.exp(-(t - 0.4) * 7) : 0;
      const no = sin(t - 0.9, 0.55) * ramp(t, 0.9, 1.5), sigh = 0.5 + 0.5 * sin(t, 0.28, -0.3);
      return {
        right: { hand: [mix(-9.5, 0.5 + 0.7 * no, hit), mix(15.5, 14.9 - 0.3 * sigh, hit), mix(5, 7.1, hit)], elbow: [-0.7, -1, 0.1] },
        left: { hand: [6.8, 0.6, 1 + 0.4 * sigh], elbow: [0.6, 0, -1] },
        body: { y: -0.5 * hit - 0.5 * jolt - 0.25 * sigh, pitch: mix(-0.08, 0.13, hit) + 0.03 * sigh, yaw: 0.05 * no },
        head: { pitch: mix(-0.12, 0.17, hit) + 0.14 * jolt, yaw: 0.13 * no - 0.16 * hit, roll: 0.08 * hit },
        lids: ramp(t, 0.2, 0.34), mouth: 0,
      };
    } },

  { id: 'shrug', short: 'Shrug', label: 'Shrug', key: '7', still: 0.2,
    at(t) {
      // Up, hold, let go; the next one tilts the other way.
      const T = 2.5, side = Math.floor(t / T) % 2 ? -1 : 1, u = hold(mod(t, T), 0.02, 0.2, 1.35, 1.8);
      const hand = { hand: [mix(-8.6, -12.6, u), mix(3.4, 10.2, u), mix(4.2, 4.6, u)], elbow: [-0.25, -1, -0.5] };
      return {
        right: hand, left: hand, mirror: true,
        body: { x: -0.5 * side * u, y: -0.8 + 1.1 * u, roll: 0.05 * side * u, pitch: -0.05 * u },
        head: { roll: 0.24 * side * u, yaw: 0.14 * side * u, pitch: 0.08 - 0.1 * u },
        gaze: [-0.7 * side * u, -0.5 * u], mouth: u > 0.6 && mod(t, T) < 0.75 ? 1 : 0, lids: 0.2 * u,
      };
    } },

  { id: 'clap', short: 'Clap', label: 'Clap', key: '8',
    at(t) {
      // Quick claps that travel from side to side, the whole body bouncing with them.
      const open = (0.5 + 0.5 * sin(t, 2.5, 0.25)) ** 0.8, s = sin(t, 0.3125), lift = 0.9 * sin(t, 0.625);
      const arm = (m) => ({ hand: [m * (2.1 + 3.4 * open) + 1.3 * s, 8.6 + lift + 0.7 * open, 7.2], elbow: [m, -0.8, 0] });
      return {
        right: arm(-1), left: arm(1),
        body: { x: 0.9 * s, y: -0.9 + 0.8 * open, yaw: 0.16 * s, roll: -0.05 * s, pitch: 0.05 - 0.05 * open },
        head: { pitch: 0.08 - 0.1 * open, yaw: 0.08 * s, roll: -0.12 * s },
        mouth: 1,
      };
    } },

  { id: 'dab', short: 'Dab', label: 'Dab', key: '9', still: 0.9,
    at(t) {
      // Gather, snap, hold with a small pulse; then the same to the other side.
      const T = 1.9, side = Math.floor(t / T) % 2 ? -1 : 1, c = mod(t, T);
      const go = ramp(c, 0.2, 0.34), pulse = 0.5 + 0.5 * sin(c - 0.34, 1.6, -0.25);
      const bent = { hand: [mix(-5, -0.8, go), mix(8, 15.4, go), mix(6, 7, go)], elbow: [-1, mix(-1, 0.1, go), 0.2] };
      const far = { hand: [mix(5, 14.1, go), mix(8, 15.6 + 0.5 * pulse, go), mix(6, 0.8, go)], elbow: [0.3, -1, -0.3] };
      const m = side > 0 ? { right: bent, left: far } : { right: { hand: flip(far.hand), elbow: flip(far.elbow) }, left: { hand: flip(bent.hand), elbow: flip(bent.elbow) } };
      return {
        ...m,
        body: { x: side * 0.9 * go, y: mix(-1.9, -0.8 - 0.35 * pulse, go), roll: side * mix(0, 0.17, go), yaw: side * -0.12 * go, pitch: 0.1 },
        head: { pitch: mix(0.15, 0.38, go), yaw: side * -0.35 * go, roll: side * 0.16 * go },
        lids: go, mouth: 0,
      };
    } },

  { id: 'dance', short: 'Dance', label: 'Dance', key: '0', still: 0.2,
    at(t) {
      // 120 bpm: eight beats of groove with the fists going up in turn, then eight of floss.
      const beat = t * 2, part = mod(beat, 16), floss = hold(part, 7.6, 8.2, 15.5, 16);
      const s = Math.sin((Math.PI * beat) / 2 + 0.6), bob = Math.abs(Math.sin(Math.PI * beat));
      const arm = (m) => {
        const up = 0.5 - 0.5 * m * s;
        const groove = [m * mix(7.6, 9.6, up), mix(6.6, 16.6, up), mix(6, 3, up)];
        // Floss: both arms swing to the same side, one in front of the hips and one behind.
        const f = Math.sin(Math.PI * beat), front = m * Math.sin((Math.PI * beat) / 2) > 0 ? 1 : -1;
        const swing = [m * 7.5 + 5.5 * f, 1.6 + 0.8 * Math.abs(f), 4.6 * front];
        return { hand: groove.map((v, i) => mix(v, swing[i], floss)), elbow: [m, mix(-0.6, 0.1, floss), mix(0, -0.6, floss)] };
      };
      const hip = mix(1.5 * s, -1.6 * Math.sin(Math.PI * beat), floss);
      return {
        right: arm(-1), left: arm(1),
        body: { x: hip, y: -1.3 + 1.1 * bob, roll: 0.07 * hip, yaw: mix(0.24 * s, 0, floss), pitch: 0.04 },
        head: { roll: -0.1 * hip, pitch: 0.1 - 0.16 * bob, yaw: mix(-0.14 * s, 0, floss) },
        mouth: part > 3.5 && part < 5.5 ? 1 : 0, lids: hold(part, 1.5, 1.7, 3.3, 3.5),
      };
    } },

  { id: 'flex', short: 'Flex', label: 'Flex (biceps)', key: '-', still: 0.2,
    at(t) {
      // Both arms up, squeeze twice; then show off one arm and look at it, then the other.
      const c = mod(t, 6.6);
      const one = hold(c, 2.2, 2.5, 4.1, 4.4) - hold(c, 4.4, 4.7, 6.3, 6.6);   // + shows the right arm, - the left
      const squeeze = Math.max(0, sin(t, 1.36, -0.2)) ** 2;
      const arm = (m) => {
        const rest = clamp01(m * one);   // the other arm goes to the hip
        const up = [m * (10.2 - 1.6 * squeeze), 16.2 + 0.4 * squeeze, 1.6], hip = [m * 8.2, 2.6, 2];
        return { hand: up.map((v, i) => mix(v, hip[i], rest)), elbow: [m, mix(-0.15, 0.1, rest), mix(0, -0.7, rest)] };
      };
      return {
        right: arm(-1), left: arm(1),
        body: { x: 0.8 * one, y: -0.9 + 0.6 * squeeze, roll: -0.06 * one, yaw: 0.2 * one, pitch: -0.05 - 0.04 * squeeze },
        head: { yaw: -0.5 * one, pitch: -0.06 + 0.05 * squeeze, roll: 0.08 * one },
        gaze: [-0.7 * one, 0], mouth: 0, lids: 0.12 + 0.2 * squeeze,
      };
    } },

  { id: 'bow', short: 'Bow', label: 'Bow (ends by itself)', key: '=', once: 3, still: 0.6,
    at(t) {
      // A flourish of the arm, a deep bow with a hand on the chest, and back up.
      const open = hold(t, 0, 0.3, 0.45, 0.8), down = hold(t, 0.5, 1, 1.9, 2.5);
      return {
        right: { hand: [mix(-1.8, -12.5, open), mix(7.6, 14, open), mix(5.4, 4, open)], elbow: [-1, -0.5, -0.1] },
        left: { hand: [mix(9, 13, down), mix(2.5, 7.5, down), mix(0, -4.5, down)], elbow: [0.3, 0.3, -1] },
        body: { y: -1.1 * down - 0.3, pitch: 0.72 * down - 0.08 * open, yaw: -0.1 * open },
        head: { pitch: 0.3 * down - 0.08 * open, roll: 0.06 * open },
        lids: hold(t, 0.6, 0.8, 1.9, 2.2), mouth: 0,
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
      lids: 1, mouth: 0,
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
const FADE_IN = 0.28, FADE_OUT = 0.5;   // seconds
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
    // The body leads, the upper arms follow, and the forearms and head trail a little behind.
    const arm = () => ({ q: new RotationSpring(21, 0.62), qe: new RotationSpring(17, 0.55) });
    this.arms = { left: arm(), right: arm() };
    this.body = { x: new Spring(15, 0.7), y: new Spring(26, 0.62), pitch: new Spring(16, 0.65), yaw: new Spring(15, 0.65), roll: new Spring(15, 0.65) };
    this.head = { pitch: new Spring(15, 0.55), yaw: new Spring(13, 0.6), roll: new Spring(12, 0.5) };
    this.lids = new Spring(30, 1);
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

    // Hips and torso. Every pose gathers itself with a quick dip before it moves.
    const dip = on ? -1.1 * Math.sin(Math.PI * clamp01(this.t / 0.2)) : 0;
    const b = this.body, fb = f.body || {}, o = this.out.body;
    for (const key of Object.keys(b)) b[key].step((fb[key] || 0) + (key === 'y' ? dip : 0), dt);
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

    // Legs: the feet stay where they are while the hips move.
    for (const side of SIDES) {
      const tr = tracked.legs?.[side] || { w: 0, seen: false }, out = this.out.legs[side];
      plantLeg(side, o.x, o.y, out.q, out.qk);
      const share = k / (k + tr.w * (1 - k) || 1);
      if (share < 1) { out.q.copy(_q.copy(tr.q).slerp(out.q, share)); out.qk.copy(_q.copy(tr.qk).slerp(out.qk, share)); }
      out.w = tr.w + (1 - tr.w) * k;
      out.seen = tr.seen;
      pose.legs[side] = out;
    }

    // Face
    if (on && f.mouth) pose.mouthLevel = Math.max(pose.mouthLevel | 0, f.mouth);
    const lid = clamp01(this.lids.step(f.lids || 0, dt)) * k;
    pose.lidL = Math.max(tracked.lidL ?? (tracked.blinkL ? 1 : 0), lid);
    pose.lidR = Math.max(tracked.lidR ?? (tracked.blinkR ? 1 : 0), lid);
    if (lid > 0.6) pose.blinkL = pose.blinkR = true;   // skins without moving eyelids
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
    for (const s of [...Object.values(this.body), ...Object.values(this.head), this.lids, ...Object.values(this.gaze)]) s.set(0);
  }
}
