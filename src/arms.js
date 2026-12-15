// Body-pose landmarks -> Minecraft arm rotations.
//
// The arm block's inner face (towards the body when hanging) is the palm. The hand's
// knuckle line (index minus pinky) gives which way the block's front should face:
// palm towards the body -> knuckles forward -> front faces forward (the rest pose);
// palm towards the camera -> knuckles point sideways -> inner face turns to the front.
//
// With elbows: the upper arm points shoulder -> elbow and the forearm bends at a hinge.
// When the arm is fairly straight the whole arm turns with the hand; as the elbow bends,
// the bend decides the upper arm's turn and the hand only twists the forearm.
// Without elbows: the rigid arm points at the wrist (or elbow) and turns with the hand.
import * as THREE from 'three';
import { OneEuroVec3, stabilityToMinCutoff, responseToBeta } from './filters.js';

// MediaPipe pose landmark indices (subject's own left/right).
const IDX = {
  left:  { shoulder: 11, elbow: 13, wrist: 15, pinky: 17, index: 19, thumb: 21 },
  right: { shoulder: 12, elbow: 14, wrist: 16, pinky: 18, index: 20, thumb: 22 },
};
/** Which of the person's arms drives this side of the model. Mirroring swaps them. */
export function personSideFor(modelSide, mirror) {
  return mirror ? (modelSide === 'left' ? 'right' : 'left') : modelSide;
}

const DOWN = new THREE.Vector3(0, -1, 0);
const FORWARD = new THREE.Vector3(0, 0, 1);   // front of the arm block / knuckle line of a resting hand
const Y_AXIS = new THREE.Vector3(0, 1, 0);

const S = new THREE.Vector3(), E = new THREE.Vector3(), W = new THREE.Vector3();
const _u = new THREE.Vector3(), _f = new THREE.Vector3(), _a = new THREE.Vector3(), _b = new THREE.Vector3(), _c = new THREE.Vector3();
const _x = new THREE.Vector3(), _y = new THREE.Vector3(), _z = new THREE.Vector3(), _h = new THREE.Vector3();
const _m = new THREE.Matrix4();
const _qU = new THREE.Quaternion(), _qE = new THREE.Quaternion(), _qT = new THREE.Quaternion(), _qW = new THREE.Quaternion();
const _qB = new THREE.Quaternion(), _qBE = new THREE.Quaternion(), _qD = new THREE.Quaternion();
// The response setting is tuned for head turns in rad/s; arm landmarks move in m/s, a few times
// slower, so the filter let go too late and the arms trailed ~0.2 s behind.
const ARM_BETA = 8;
const ARM_BRIDGE_MAX_S = 0.1;  // carry an arm along its turn for at most this long after a sample
const ARM_BRIDGE_MAX_RAD = 0.6;   // a bigger turn between two samples is a glitch, not motion: don't carry it on

// What counts as an arm. Visibility alone isn't enough: the model always answers with a whole arm, and
// gives even a made-up one a fair visibility, so its presence score counts too. Measured at the wrist on
// rendered people: arms in view 0.74+ visible and 0.84+ present, hidden ones up to 0.70 and 0.86 (lite model).
// The end of the arm therefore needs more to start (START_VIS above the setting) than to go on.
const MIN_PRESENCE = 0.5, START_VIS = 0.12, START_PRESENCE = 0.7;
const EDGE = 0.02;             // points further outside the picture than this are guesses
const CONFIRM = 3;             // samples in a row before an arm counts
const HOLD_MS = 250;           // keep the arm through bad samples for this long
const LIMB_MIN = 0.08, LIMB_MAX = 0.5, LIMB_RATIO = 2.8;   // metres; longest upper arm : forearm or the other way
const SAME_ARM = 0.09;         // metres: both elbows and both wrists this close are one arm seen twice
const MAX_SPEED = 7, JUMP_BASE = 0.15;   // m/s and m: a wrist that moved further since the last sample jumped
const JUMP_AGREE = 0.2;        // metres: two jumped samples this close together were a real move

/** out = b turned further by f times the turn from a to b (f = 0: b itself). */
function bridge(a, b, f, out) {
  out.copy(b);
  if (!(f > 0)) return out;
  _qD.copy(b).multiply(_qW.copy(a).invert());   // turn from a to b, in the same space
  if (_qD.w < 0) { _qD.x = -_qD.x; _qD.y = -_qD.y; _qD.z = -_qD.z; _qD.w = -_qD.w; }
  const angle = 2 * Math.acos(Math.min(1, _qD.w));
  if (angle < 1e-5 || angle > ARM_BRIDGE_MAX_RAD) return out;
  const sin = Math.sin(angle / 2);
  _c.set(_qD.x / sin, _qD.y / sin, _qD.z / sin);
  return out.premultiply(_qD.setFromAxisAngle(_c, angle * Math.min(f, 2)));
}

/** Signed angle from a to b around axis (a and b unit, perpendicular to axis). */
const signedAngle = (a, b, axis) => Math.atan2(_c.crossVectors(a, b).dot(axis), a.dot(b));
const inPicture = (p) => !!p && p.x > -EDGE && p.x < 1 + EDGE && p.y > -EDGE && p.y < 1 + EDGE;
const smoothstep = (e0, e1, x) => { const t = Math.max(0, Math.min(1, (x - e0) / (e1 - e0))); return t * t * (3 - 2 * t); };
/** v with its component along unit axis removed, normalised; false if too small. */
const perpTo = (v, axis, out) => { out.copy(v).addScaledVector(axis, -v.dot(axis)); const l = out.length(); if (l < 1e-4) return false; out.divideScalar(l); return true; };

export class ArmFilter {
  constructor() {
    // q: upper-arm rotation in avatar (root) space; qe: elbow rotation relative to the upper arm;
    // w: 0 = idle pose, 1 = fully tracked; hand: last seen knuckle direction (avatar space).
    // tq/tqe: target from the latest body sample (at time tT); pq/pqe: from the one before (pT).
    // q1/qe1: first stage of the two-stage easing.
    const arm = () => ({
      q: new THREE.Quaternion(), qe: new THREE.Quaternion(), w: 0, seen: false,
      q1: new THREE.Quaternion(), qe1: new THREE.Quaternion(),
      tq: new THREE.Quaternion(), tqe: new THREE.Quaternion(), pq: new THREE.Quaternion(), pqe: new THREE.Quaternion(),
      tT: null, pT: null,
      bendDir: new THREE.Vector3(0, 0, 1), hand: new THREE.Vector3(0, 0, 1), handSeen: false,
      // candidate: looks like an arm, not confirmed yet. ok: the latest sample can be used. streak: good
      // samples in a row. goodT: the last one's time. at: its wrist from the shoulder; odd: a dropped jump's.
      candidate: false, ok: false, streak: 0, goodT: -Infinity, at: null, odd: null,
    });
    this.arms = { left: arm(), right: arm() };
    this.euro = new Map();   // landmark index -> OneEuroVec3
  }

  reset() {
    for (const a of Object.values(this.arms)) {
      a.candidate = a.ok = false; a.streak = 0; a.goodT = -Infinity; a.at = a.odd = null;
      a.w = 0; a.seen = false; a.q.identity(); a.qe.identity(); a.tT = a.pT = null; a.bendDir.set(0, 0, 1); a.hand.set(0, 0, 1); a.handSeen = false;
    }
  }

  /**
   * Decides from one new sample which arms are really there: sets ok, candidate and seen.
   * need: the landmark each arm must reach, per model side. Uses the unfiltered landmarks.
   */
  judge(image, world, s, mirror, need, t) {
    const dist = (a, b) => Math.hypot(world[a].x - world[b].x, world[a].y - world[b].y, world[a].z - world[b].z);
    const score = (i) => { const p = image[i]; return Math.min(p?.visibility ?? 0, p?.presence ?? 1); };
    const found = {};
    for (const side of ['left', 'right']) {
      const arm = this.arms[side], src = IDX[personSideFor(side, mirror)], keep = arm.seen;
      const points = [src.shoulder, src.elbow, need[side]];
      const end = image[need[side]], minVis = Math.min(0.95, s.minVisibility + (keep ? 0 : START_VIS));
      const upper = dist(src.shoulder, src.elbow), fore = dist(src.elbow, src.wrist);
      found[side] = {
        src, sure: Math.min(...points.map(score)),
        ok: s.enabled && inPicture(end) && end.visibility >= minVis && (end.presence ?? 1) >= (keep ? MIN_PRESENCE : START_PRESENCE)
          && points.every((i) => (image[i]?.visibility ?? 0) >= s.minVisibility && (image[i]?.presence ?? 1) >= MIN_PRESENCE)
          && Math.min(upper, fore) >= LIMB_MIN && Math.max(upper, fore) <= LIMB_MAX && Math.max(upper / fore, fore / upper) <= LIMB_RATIO,
      };
    }
    // One arm seen as both: the side the model is less sure of gives way.
    const { left, right } = found;
    if (left.ok && right.ok && dist(left.src.elbow, right.src.elbow) < SAME_ARM && dist(left.src.wrist, right.src.wrist) < SAME_ARM) (left.sure >= right.sure ? right : left).ok = false;

    for (const side of ['left', 'right']) {
      const arm = this.arms[side], { src } = found[side];
      let ok = found[side].ok;
      if (ok) {
        const w = world[need[side]], sh = world[src.shoulder], at = { x: w.x - sh.x, y: w.y - sh.y, z: w.z - sh.z };
        const apart = (p) => Math.hypot(p.x - at.x, p.y - at.y, p.z - at.z);
        const jumped = arm.at && apart(arm.at) > JUMP_BASE + MAX_SPEED * Math.max(0, t - arm.goodT) / 1000;
        if (jumped && !(arm.odd && apart(arm.odd) < JUMP_AGREE)) { arm.odd = at; ok = false; }
        else { arm.at = at; arm.odd = null; arm.goodT = t; }
      } else arm.odd = null;
      arm.ok = ok;
      arm.streak = ok ? arm.streak + 1 : 0;
      arm.candidate = found[side].ok;
      arm.seen = arm.seen ? ok || t - arm.goodT <= HOLD_MS : arm.streak >= CONFIRM;
    }
  }

  /**
   * One Euro on the arm landmarks (11-22), once per new body sample. Depth (z) gets half the
   * cutoff, i.e. smoothing twice as strong, because it is the noisiest axis.
   */
  filterWorld(world, s, sampleT, mirror) {
    if (!world) { for (const f of this.euro.values()) f.reset(); this._world = null; return null; }
    if (!this.fresh) return this._world;
    const params = { minCutoff: stabilityToMinCutoff(s.stability ?? 0.7), beta: responseToBeta(s.response ?? 0.3) * ARM_BETA, zScale: 0.5 };
    const t = (Number.isFinite(sampleT) ? sampleT : performance.now()) / 1000;   // when the frame was taken
    const out = world.slice();
    for (let i = 11; i <= 22 && i < world.length; i++) {
      if (!this.arms[personSideFor(i % 2 ? 'left' : 'right', mirror)].ok) continue;   // a bad sample must not pull the filter along
      let f = this.euro.get(i);
      if (!f) this.euro.set(i, (f = new OneEuroVec3()));
      const v = f.set(params).filter(world[i], t);
      out[i] = { ...world[i], x: v.x, y: v.y, z: v.z };
    }
    return (this._world = out);
  }

  /**
   * image / world: the latest body sample (the same arrays until a new one lands). now: this frame's
   * time and sampleT: when that sample was taken, both ms on the performance.now() clock.
   */
  update(image, world, settings, dt, now = performance.now(), sampleT) {
    const s = settings.arms, mirror = settings.tracking.mirror, elbows = settings.model.elbows;
    const tNow = Number.isFinite(sampleT) ? sampleT : now;
    const need = {};
    for (const side of ['left', 'right']) {
      const src = IDX[personSideFor(side, mirror)];
      need[side] = elbows || s.aim !== 'elbow' ? src.wrist : src.elbow;
    }
    if (!image) world = null;
    const fresh = this.fresh = !!world && world !== this._lastWorld;
    this._lastWorld = world;
    if (fresh) this.judge(image, world, s, mirror, need, tNow);
    else if (!world || !s.enabled) {
      for (const arm of Object.values(this.arms)) {
        arm.candidate = arm.ok = false; arm.streak = 0;
        if (!s.enabled || now - arm.goodT > HOLD_MS) arm.seen = false;
      }
    }
    world = this.filterWorld(world, s, sampleT, mirror);
    // Two-stage easing (each stage like the old single one): the arm's speed changes smoothly
    // instead of jumping each time a body sample lands.
    const alpha = 1 - Math.pow(Math.min(0.97, s.smoothing * 0.5), dt * 60 * 0.5 + 1e-4);
    const offsetDeg = THREE.MathUtils.degToRad(s.twistOffset || 0);
    // MediaPipe world space: x right (in the image), y down, z away from camera.
    // Avatar space: y up, z towards the camera. Mirroring flips x and swaps sides.
    // Arm reach uses damped depth (it's the noisiest axis); hand rotation uses true depth.
    const vec = (lm, out, depth = s.depth) => out.set(lm.x * (mirror ? -1 : 1), -lm.y, -lm.z * depth);
    const vis = (i) => image?.[i]?.visibility ?? 0;
    const present = (i) => image?.[i]?.presence ?? 1;

    for (const side of ['left', 'right']) {
      const arm = this.arms[side];
      const offset = side === 'left' ? offsetDeg : -offsetDeg;   // mirrored, so one setting fixes both hands
      const src = IDX[personSideFor(side, mirror)];

      if (arm.seen && arm.ok && (fresh || arm.tT === null)) {
        vec(world[src.shoulder], S); vec(world[src.elbow], E); vec(world[src.wrist], W);
        // Hand direction: the hand points are less certain than the wrist, so accept a lower
        // visibility, and keep the last direction while they drop out.
        if (Math.min(vis(src.index), vis(src.pinky)) >= Math.min(s.minVisibility, 0.4)
          && Math.min(present(src.index), present(src.pinky)) >= MIN_PRESENCE && inPicture(image[src.index]) && inPicture(image[src.pinky])) {
          vec(world[src.index], _a, 1).sub(vec(world[src.pinky], _b, 1));
          if (_a.lengthSq() > 1e-8) { arm.hand.copy(_a.normalize()); arm.handSeen = true; }
        }
        const useHand = s.handTwist && arm.handSeen;

        if (elbows) {
          _u.subVectors(E, S); _f.subVectors(W, E);
          if (_u.lengthSq() < 1e-6 || _f.lengthSq() < 1e-6) continue;
          _u.normalize(); _f.normalize();
          // Upper arm's front: the bend direction when the elbow is bent, the hand's when straight.
          _z.copy(_f).addScaledVector(_u, -_f.dot(_u));
          const bentness = smoothstep(0.15, 0.5, _z.length());
          const haveBend = _z.lengthSq() > 1e-6 && _z.normalize();
          const haveHand = useHand && perpTo(arm.hand, _u, _h);
          if (haveHand) _h.applyAxisAngle(_u, -offset);
          if (haveBend && haveHand) {
            _a.copy(_h).multiplyScalar(1 - bentness).addScaledVector(_z, bentness);
            if (_a.lengthSq() > 0.01) _z.copy(_a.normalize()); else if (bentness < 0.5) _z.copy(_h);
          } else if (haveHand) _z.copy(_h);
          else if (!haveBend || bentness < 1) {
            // No hand and arm nearly straight: keep the previous turn.
            if (!perpTo(arm.bendDir, _u, _z) && !perpTo(FORWARD, _u, _z)) _z.set(1, 0, 0);
          }
          arm.bendDir.copy(_z);
          // Upper arm frame: local -Y along the arm, local +Z (the arm's front) as chosen above.
          _y.copy(_u).negate();
          _x.crossVectors(_y, _z).normalize();
          _z.crossVectors(_x, _y);
          _qU.setFromRotationMatrix(_m.makeBasis(_x, _y, _z));
          // Elbow: aim the forearm at the wrist from inside the upper arm's frame. When the
          // upper arm's front follows the bend this is a pure hinge; while it's blending
          // towards the hand it may lean slightly sideways so the forearm still hits the wrist.
          _b.copy(_f).applyQuaternion(_qW.copy(_qU).invert());
          _qE.setFromUnitVectors(DOWN, _b);
          // Remaining hand turn twists the forearm around its own length.
          _qW.copy(_qU).multiply(_qE);
          if (useHand && perpTo(arm.hand, _f, _a)) {
            _a.applyAxisAngle(_f, -offset);
            if (perpTo(_b.copy(FORWARD).applyQuaternion(_qW), _f, _b)) {
              _qT.setFromAxisAngle(Y_AXIS, -signedAngle(_b, _a, _f) * s.twistAmount);   // local +Y points back up the forearm
              _qE.multiply(_qT);
            }
          }
        } else {
          _f.subVectors(s.aim === 'elbow' ? E : W, S);
          if (_f.lengthSq() < 1e-6) continue;
          _f.normalize();
          _qU.setFromUnitVectors(DOWN, _f);
          if (useHand && perpTo(arm.hand, _f, _a)) {
            _a.applyAxisAngle(_f, -offset);
            if (perpTo(_b.copy(FORWARD).applyQuaternion(_qU), _f, _b)) {
              _qT.setFromAxisAngle(_f, signedAngle(_b, _a, _f) * s.twistAmount);
              _qU.premultiply(_qT);
            }
          }
          _qE.identity();
        }

        if (arm.tT === null) { arm.pq.copy(_qU); arm.pqe.copy(_qE); arm.pT = tNow; }
        else { arm.pq.copy(arm.tq); arm.pqe.copy(arm.tqe); arm.pT = arm.tT; }
        arm.tq.copy(_qU); arm.tqe.copy(_qE); arm.tT = tNow;
        if (arm.w < 0.01) { arm.q.copy(_qU); arm.qe.copy(_qE); arm.q1.copy(_qU); arm.qe1.copy(_qE); }   // first sight: no swing-in
      }
      if (arm.seen && arm.tT !== null) {
        // Between body samples, keep turning the way the arm was turning for the time since the
        // sample was taken, so it glides instead of waiting and jumping.
        const since = Math.min(ARM_BRIDGE_MAX_S * 1000, Math.max(0, now - arm.tT));
        const span = arm.tT - arm.pT;
        const f = span > 1 && span < 250 ? since / span : 0;
        bridge(arm.pq, arm.tq, f, _qB); bridge(arm.pqe, arm.tqe, f, _qBE);
        arm.q1.slerp(_qB, alpha); arm.q.slerp(arm.q1, alpha);
        arm.qe1.slerp(_qBE, alpha); arm.qe.slerp(arm.qe1, alpha);
      } else if (!arm.seen) {
        arm.tT = arm.pT = null;
        arm.handSeen = false;
        if (!arm.candidate) {   // while it's being confirmed its filters keep going
          arm.at = arm.odd = null;
          for (const i of Object.values(src)) this.euro.get(i)?.reset();   // fresh start when it comes back
        }
      }
      // Fade between idle and tracked so arms entering/leaving the frame don't pop.
      const target = arm.seen ? 1 : 0;
      arm.w += (target - arm.w) * Math.min(1, dt * (arm.seen ? 8 : 3));
    }
    return this.arms;
  }
}
