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
//
// A sample goes through: arm-gate.js (is it an arm?) -> arm-points.js (where are its joints?) ->
// One Euro filters -> solveArm (which way do the bones point?) -> easing between samples (here).
import * as THREE from 'three';
import { OneEuroVec3, stabilityToMinCutoff, responseToBeta } from './filters.js';
import { ArmGate, pointOk } from './arm-gate.js';
import { armPoints } from './arm-points.js';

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
const X_AXIS = new THREE.Vector3(1, 0, 0);
const Y_AXIS = new THREE.Vector3(0, 1, 0);

const _u = new THREE.Vector3(), _f = new THREE.Vector3(), _e = new THREE.Vector3(), _w = new THREE.Vector3();
const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _c = new THREE.Vector3();
const _x = new THREE.Vector3(), _y = new THREE.Vector3(), _z = new THREE.Vector3(), _h = new THREE.Vector3();
const _m = new THREE.Matrix4();
const _qU = new THREE.Quaternion(), _qE = new THREE.Quaternion(), _qT = new THREE.Quaternion(), _qW = new THREE.Quaternion();
const _qB = new THREE.Quaternion(), _qD = new THREE.Quaternion();
const SIDES = ['left', 'right'];
// The response setting is tuned for head turns in rad/s; arm landmarks move in m/s, a few times
// slower, so the filter let go too late and the arms trailed ~0.2 s behind.
const ARM_BETA = 8;
const ARM_BRIDGE_MAX_S = 0.1;  // carry an arm along its turn for at most this long after a sample
const ARM_BRIDGE_MAX_RAD = 0.6;   // a bigger turn between two samples is a glitch, not motion: don't carry it on
const HAND_KEEP_MS = 600;      // the hand's direction outlives the finger points by this long
const FRONT_PULL = 0.1;        // without a hand or a bend, how much of the arm's front returns forwards per sample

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
const smoothstep = (e0, e1, x) => { const t = Math.max(0, Math.min(1, (x - e0) / (e1 - e0))); return t * t * (3 - 2 * t); };
/** v with its component along unit axis removed, normalised; false if too small. */
const perpTo = (v, axis, out) => { out.copy(v).addScaledVector(axis, -v.dot(axis)); const l = out.length(); if (l < 1e-4) return false; out.divideScalar(l); return true; };

/**
 * The front of an arm along unit axis when nothing shows which way it faces: the last front, carried
 * along without spinning, easing back to forwards. (A fixed rule would spin the arm somewhere.)
 */
function carryFront(last, axis, out) {
  if (!perpTo(last, axis, out) && !perpTo(FORWARD, axis, out)) return out.set(1, 0, 0);
  if (perpTo(FORWARD, axis, _a)) { _a.multiplyScalar(FRONT_PULL).add(out); perpTo(_a, axis, out); }
  return out;
}

/** Rotation of an arm bone: local -Y along unit axis, local +Z (its front) towards front. */
function boneFrame(axis, front, out) {
  _y.copy(axis).negate();
  _x.crossVectors(_y, front).normalize();
  _z.crossVectors(_x, _y);
  return out.setFromRotationMatrix(_m.makeBasis(_x, _y, _z));
}

/**
 * Upper-arm rotation qU and elbow rotation qE for an arm. elbow / wrist: from the shoulder, avatar
 * space; wrist null: only the upper arm is known. hand: unit knuckle direction or null. front: the
 * arm's last front, updated. Returns false when the joints coincide, so there is no direction.
 */
export function solveArm({ elbow, wrist, hand, front, elbows, aimElbow, twist, offset, restBend }, qU, qE) {
  if (!elbows || !wrist) {
    _f.copy(wrist && !aimElbow ? wrist : elbow);
    if (_f.lengthSq() < 1e-6) return false;
    _f.normalize();
    boneFrame(_f, carryFront(front, _f, _h), qU);
    front.copy(_h);
    if (!elbows) {
      qE.identity();
      if (hand && perpTo(hand, _f, _a)) {
        _a.applyAxisAngle(_f, -offset);
        // Twist from the plain (untwisted) arm, so "twist amount" scales the hand's turn only.
        if (!perpTo(FORWARD, _f, _b)) _b.copy(_h);
        const turn = signedAngle(_b, _a, _f) * twist;
        boneFrame(_f, _b.applyAxisAngle(_f, turn), qU);
        front.copy(_b);
      }
    } else qE.setFromAxisAngle(X_AXIS, -restBend);   // hand out of view: the forearm hangs loosely
    return true;
  }

  _u.copy(elbow); _f.subVectors(wrist, elbow);
  if (_u.lengthSq() < 1e-6 || _f.lengthSq() < 1e-6) return false;
  _u.normalize(); _f.normalize();
  // Upper arm's front: the bend direction when the elbow is bent, the hand's (or the last one) when straight.
  _b.copy(_f).addScaledVector(_u, -_f.dot(_u));
  const bentness = smoothstep(0.15, 0.5, _b.length());
  const haveBend = _b.lengthSq() > 1e-6;
  if (haveBend) _b.normalize();
  if (hand && perpTo(hand, _u, _h)) _h.applyAxisAngle(_u, -offset); else carryFront(front, _u, _h);
  if (haveBend) {
    _a.copy(_h).multiplyScalar(1 - bentness).addScaledVector(_b, bentness);
    if (_a.lengthSq() > 0.01) _h.copy(_a.normalize()); else if (bentness >= 0.5) _h.copy(_b);
  }
  front.copy(_h);
  boneFrame(_u, _h, qU);
  // Elbow: aim the forearm at the wrist from inside the upper arm's frame. When the upper arm's
  // front follows the bend this is a pure hinge; while it's blending towards the hand it may lean
  // slightly sideways so the forearm still hits the wrist.
  qE.setFromUnitVectors(DOWN, _b.copy(_f).applyQuaternion(_qW.copy(qU).invert()));
  // Remaining hand turn twists the forearm around its own length.
  if (hand && perpTo(hand, _f, _a) && perpTo(_b.copy(FORWARD).applyQuaternion(_qW.copy(qU).multiply(qE)), _f, _b)) {
    _a.applyAxisAngle(_f, -offset);
    qE.multiply(_qT.setFromAxisAngle(Y_AXIS, -signedAngle(_b, _a, _f) * twist));   // local +Y points back up the forearm
  }
  return true;
}

export class ArmFilter {
  constructor() {
    // q: upper-arm rotation in avatar (root) space; qe: elbow rotation relative to the upper arm;
    // w: 0 = idle pose, 1 = fully tracked; seen / candidate: see arm-gate.js.
    // tq/tqe: target from the latest body sample (at time tT); pq/pqe: from the one before (pT).
    // q1/qe1: first stage of the two-stage easing. front: the arm's front; hand: last seen knuckle
    // direction, at handT (both avatar space).
    const quat = () => new THREE.Quaternion();
    const arm = () => ({
      q: quat(), qe: quat(), w: 0, seen: false, candidate: false,
      q1: quat(), qe1: quat(), tq: quat(), tqe: quat(), pq: quat(), pqe: quat(), tT: null, pT: null,
      front: new THREE.Vector3(0, 0, 1), hand: new THREE.Vector3(0, 0, 1), handT: -Infinity,
    });
    this.arms = { left: arm(), right: arm() };
    this.gate = new ArmGate();
    this.euro = new Map();   // landmark number -> OneEuroVec3
    this.reset();
  }

  reset() {
    for (const a of Object.values(this.arms)) { this.release(a); a.w = 0; a.q.identity(); a.qe.identity(); }
    this.gate.reset();
    this.euro.clear();
    this.lastWorld = null;
    this.setup = null;
  }

  /** Forget where an arm was; it fades back to the idle pose by itself. */
  release(arm) {
    arm.seen = arm.candidate = false;
    arm.tT = arm.pT = null;
    arm.handT = -Infinity;
    arm.front.copy(FORWARD);
  }

  /** One Euro on a joint. Depth (z) is smoothed twice as strongly: it is the noisiest axis. */
  smooth(i, p, s, t) {
    let f = this.euro.get(i);
    if (!f) this.euro.set(i, (f = new OneEuroVec3()));
    return f.set({ minCutoff: stabilityToMinCutoff(s.stability ?? 0.7), beta: responseToBeta(s.response ?? 0.3) * ARM_BETA, zScale: 0.5 }).filter(p, t / 1000);
  }

  /** A new sample of one arm the gate let through: its new target rotations. */
  sampleArm(side, src, image, points, settings, t) {
    const s = settings.arms, mirror = settings.tracking.mirror, arm = this.arms[side], partial = this.gate[side].partial;
    // MediaPipe: x right (in the image), y down, z away from the camera. Avatar space: y up, z
    // towards the camera. Mirroring flips x and swaps sides. Arm reach uses damped depth (it's the
    // noisiest axis); hand rotation uses true depth.
    const vec = (i, out, depth) => { const p = this.smooth(i, points[i], s, t); return out.set(p.x * (mirror ? -1 : 1), -p.y, -p.z * depth); };
    vec(src.elbow, _e, s.depth);
    if (!partial) vec(src.wrist, _w, s.depth); else for (const i of [src.wrist, src.index, src.pinky]) this.euro.get(i)?.reset();
    // Hand direction: the hand points are less certain than the wrist, so accept a lower
    // visibility, and keep the last direction while they drop out briefly.
    const handVis = Math.min(s.minVisibility, 0.4);
    if (!partial && pointOk(image[src.index], handVis) && pointOk(image[src.pinky], handVis)) {
      vec(src.index, _a, 1).sub(vec(src.pinky, _b, 1));
      if (_a.lengthSq() > 1e-8) { arm.hand.copy(_a.normalize()); arm.handT = t; }
    }
    const offset = THREE.MathUtils.degToRad(s.twistOffset || 0);
    const ok = solveArm({
      elbow: _e, wrist: partial ? null : _w, front: arm.front,
      hand: s.handTwist && t - arm.handT <= HAND_KEEP_MS ? arm.hand : null,
      elbows: settings.model.elbows, aimElbow: s.aim === 'elbow', twist: s.twistAmount,
      offset: side === 'left' ? offset : -offset,   // mirrored, so one setting fixes both hands
      restBend: THREE.MathUtils.degToRad(settings.animation?.elbowBend ?? 10),
    }, _qU, _qE);
    if (!ok) return;

    if (arm.tT === null) { arm.pq.copy(_qU); arm.pqe.copy(_qE); arm.pT = t; }
    else { arm.pq.copy(arm.tq); arm.pqe.copy(arm.tqe); arm.pT = arm.tT; }
    arm.tq.copy(_qU); arm.tqe.copy(_qE); arm.tT = t;
    if (arm.w < 0.01) { arm.q.copy(_qU); arm.qe.copy(_qE); arm.q1.copy(_qU); arm.qe1.copy(_qE); }   // first sight: no swing-in
  }

  /**
   * image / world: the latest body sample (the same arrays until a new one lands), or null. now: this
   * frame's time and sampleT: when that sample was taken, both ms on the performance.now() clock.
   * aspect: the webcam picture's width / height.
   */
  update(image, world, settings, dt, now = performance.now(), sampleT, aspect) {
    const s = settings.arms, mirror = settings.tracking.mirror, elbows = settings.model.elbows;
    const setup = `${mirror} ${elbows} ${s.aim}`;   // these change what the numbers mean: start over
    if (setup !== this.setup) { if (this.setup !== null) this.reset(); this.setup = setup; }
    if (!image || !s.enabled) world = null;
    const fresh = !!world && world !== this.lastWorld;
    this.lastWorld = world;

    const joints = {};
    for (const side of SIDES) {
      const src = IDX[personSideFor(side, mirror)];
      joints[side] = { ...src, end: !elbows && s.aim === 'elbow' ? src.elbow : src.wrist };
    }
    if (fresh) {
      const t = Number.isFinite(sampleT) ? sampleT : now;
      this.gate.sample(image, world, joints, s.minVisibility, t);
      const points = armPoints(image, world, aspect);
      for (const side of SIDES) {
        // An arm still being confirmed is measured too, so its filters have settled when it counts.
        if (this.gate[side].ok) this.sampleArm(side, joints[side], image, points, settings, t);
      }
    } else if (!s.enabled) this.gate.reset();
    else this.gate.idle(!!world, now);

    // Two-stage easing: the arm's speed changes smoothly instead of jumping when a sample lands.
    const alpha = 1 - Math.pow(Math.min(0.97, s.smoothing * 0.5), dt * 60 * 0.5 + 1e-4);
    for (const side of SIDES) {
      const arm = this.arms[side], gate = this.gate[side];
      arm.seen = gate.seen; arm.candidate = gate.candidate;
      if (arm.seen && arm.tT !== null) {
        // Between body samples, keep turning the way the arm was turning for the time since the
        // sample was taken, so it glides instead of waiting and jumping.
        const since = Math.min(ARM_BRIDGE_MAX_S * 1000, Math.max(0, now - arm.tT)), span = arm.tT - arm.pT;
        const f = span > 1 && span < 250 ? since / span : 0;
        arm.q1.slerp(bridge(arm.pq, arm.tq, f, _qB), alpha); arm.q.slerp(arm.q1, alpha);
        arm.qe1.slerp(bridge(arm.pqe, arm.tqe, f, _qB), alpha); arm.qe.slerp(arm.qe1, alpha);
      } else if (!arm.seen && !arm.candidate) {
        this.release(arm);
        for (const i of Object.values(joints[side])) this.euro.get(i)?.reset();   // fresh start when it comes back
      }
      // Fade between idle and tracked so arms entering/leaving the frame don't pop.
      arm.w += ((arm.seen ? 1 : 0) - arm.w) * Math.min(1, dt * (arm.seen ? 8 : 3));
    }
    return this.arms;
  }
}
