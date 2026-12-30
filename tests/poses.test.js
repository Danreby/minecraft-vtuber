// Built-in poses (src/poses.js): hands go where the pose says, the body moves without jumps,
// and the tracked pose is left alone.
const { test, before } = require('node:test');
const assert = require('node:assert/strict');

let THREE, P, Q;
before(async () => { THREE = await import('three'); P = await import('../src/poses.js'); Q = () => new THREE.Quaternion(); });

const settings = { tracking: { bodyFollow: 0.3 }, model: { elbows: true, elbowRow: 5 } };
const joints = (k, w = 0) => ({ left: { q: Q(), [k]: Q(), w, seen: w > 0 }, right: { q: Q(), [k]: Q(), w, seen: w > 0 } });
const tracked = (over = {}) => ({ headYaw: 0, headPitch: 0, headRoll: 0, lean: 0, mouthLevel: 0, lidL: 0, lidR: 0, arms: joints('qe'), legs: joints('qk'), torso: { q: Q(), w: 0 }, ...over });
const run = (player, seconds, { dt = 1 / 60, pose = tracked(), each } = {}) => {
  let p;
  for (let i = 0, n = Math.round(seconds / dt); i < n; i++) { p = player.apply(pose, settings, dt); each?.(p, i * dt); }
  return p;
};
/** Where a hand is, in avatar space relative to the hips. */
const handAt = (p, side) => {
  const a = p.arms[side];
  const bodyQ = p.body?.q || Q();
  const elbow = new THREE.Vector3(0, -3.5, 0), fore = new THREE.Vector3(0, -6.5, 0).applyQuaternion(a.qe);
  return new THREE.Vector3(side === 'left' ? 6 : -6, 10, 0).applyQuaternion(bodyQ).add(elbow.add(fore).applyQuaternion(a.q));
};

test('aim points the upper arm and forearm the way it is told', () => {
  const DOWN = new THREE.Vector3(0, -1, 0), q = Q(), qe = Q();
  const upper = new THREE.Vector3(-0.6, -0.5, 0.6).normalize(), fore = new THREE.Vector3(0.83, 0.1, 0.55).normalize();
  P.aim(upper, fore, true, q, qe);
  assert.ok(DOWN.clone().applyQuaternion(q).distanceTo(upper) < 1e-4);
  assert.ok(DOWN.clone().applyQuaternion(qe).applyQuaternion(q).distanceTo(fore) < 1e-4);
});

test('reach puts the hand on its target, with the elbow on the side asked for', () => {
  const shoulder = new THREE.Vector3(-6, 10, 0), u = new THREE.Vector3(), f = new THREE.Vector3();
  P.reach([-2, 11, 6], [-1, -1, 0], shoulder, 3.5, u, f);
  const hand = shoulder.clone().addScaledVector(u, 3.5).addScaledVector(f, 6.5);
  assert.ok(hand.distanceTo(new THREE.Vector3(-2, 11, 6)) < 1e-4, hand.toArray().join());
  assert.ok(u.x < 0 || u.y < 0);
  P.reach([40, 40, 0], [-1, -1, 0], shoulder, 3.5, u, f);   // out of reach: as far as it goes, still a number
  assert.ok(Number.isFinite(u.x) && Number.isFinite(f.x));
});

test('no pose ever jumps: in, through 20 s, and out', () => {
  for (const def of P.POSES) {
    const player = new P.PosePlayer();
    player.toggle(def.id);
    let last = null, worst = 0;
    const each = (p) => {
      const now = { l: handAt(p, 'left'), r: handAt(p, 'right'), y: p.body?.y || 0, yaw: p.headYaw };
      if (last && p.arms.left.w > 0.99 && last.w > 0.99) worst = Math.max(worst, now.l.distanceTo(last.l), now.r.distanceTo(last.r));
      if (last) { assert.ok(Math.abs(now.y - last.y) < 1, `${def.id}: hips jump`); assert.ok(Math.abs(now.yaw - last.yaw) < 0.12, `${def.id}: head jumps`); }
      last = { ...now, w: p.arms.left.w };
      for (const v of [...p.arms.left.q.toArray(), ...p.arms.right.qe.toArray(), p.headYaw, p.headPitch, p.headRoll]) assert.ok(Number.isFinite(v), def.id);
    };
    run(player, 20, { each });
    assert.ok(worst < 3.2, `${def.id}: a hand moved ${worst.toFixed(2)} px in one frame`);
    if (player.active) player.toggle(def.id);
    run(player, 1, { each });
    assert.equal(player.def, null, `${def.id} lets go`);
  }
});

test('switching poses carries on from where the arms are', () => {
  const player = new P.PosePlayer();
  player.toggle('cheer');
  const before = handAt(run(player, 0.5), 'right');
  player.toggle('facepalm');
  const after = handAt(run(player, 1 / 60), 'right');
  assert.ok(before.distanceTo(after) < 2, `moved ${before.distanceTo(after)}`);
});

test('the motion is the same at 30 and 120 fps', () => {
  const at = (dt) => { const p = new P.PosePlayer(); p.toggle('wave'); return handAt(run(p, 2, { dt }), 'right'); };
  assert.ok(at(1 / 30).distanceTo(at(1 / 120)) < 1.2);
});

test('clapping hands meet', () => {
  const player = new P.PosePlayer();
  player.toggle('clap');
  let min = 99, max = 0;
  run(player, 2.2, { each: (p, t) => { if (t < 0.6) return; const d = handAt(p, 'left').distanceTo(handAt(p, 'right')); min = Math.min(min, d); max = Math.max(max, d); } });
  assert.ok(min > 2.4 && min < 4.6, `closest ${min.toFixed(2)} px (an arm is 4 wide)`);
  assert.ok(max > 7, `widest ${max.toFixed(2)}`);
});

test('the feet stay planted while the hips move, and leave the ground on a jump', () => {
  const q = Q(), qk = Q();
  const foot = (side, x, y) => {
    P.plantLeg(side, x, y, q, qk);
    const shin = new THREE.Vector3(0, -6, 0).applyQuaternion(qk).add(new THREE.Vector3(0, -6, 0)).applyQuaternion(q);
    return shin.add(new THREE.Vector3(x, y, 0));
  };
  const rest = foot('left', 0, 0);
  for (const [x, y] of [[1, -0.5], [-1.2, -2], [0.5, -1]]) assert.ok(foot('left', x, y).distanceTo(rest) < 0.15, `hips at ${x}, ${y}`);
  assert.ok(foot('left', 0, 3).y > rest.y + 2.5);
});

test('poses follow the tracked torso, not the head', () => {
  const hand = (pose) => { const p = new P.PosePlayer(); p.toggle('flex'); return run(p, 1, { pose }).arms.right.q; };
  const plain = hand(tracked());
  assert.ok(hand(tracked({ headYaw: 0.8 })).angleTo(plain) < 1e-3, 'turning only the head leaves the arms alone');
  const turn = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), 0.5);
  assert.ok(hand(tracked({ torso: { q: turn, w: 1 } })).angleTo(turn.clone().multiply(plain)) < 1e-3, 'turning the torso turns the arms');
});

test('eyelids close for a facepalm, also the floating ones', () => {
  const player = new P.PosePlayer();
  player.toggle('facepalm');
  const p = run(player, 1);
  assert.ok(p.lidL > 0.97 && p.lidR > 0.97 && p.blinkL && p.blinkR);
});

test('a hand the pose can spare stays yours while the camera sees it', () => {
  const pose = tracked({ arms: joints('qe', 1) });
  pose.arms.left.q.setFromAxisAngle(new THREE.Vector3(0, 0, 1), 1);
  const player = new P.PosePlayer();
  player.toggle('wave');
  const p = run(player, 1, { pose });
  assert.ok(p.arms.left.q.angleTo(pose.arms.left.q) < 1e-3, 'left arm tracked');
  assert.ok(p.arms.right.q.angleTo(pose.arms.right.q) > 1, 'right arm waves');
});

test('every pose plays once and ends by itself; only the nap stays on', () => {
  for (const def of P.POSES) {
    const player = new P.PosePlayer();
    player.toggle(def.id);
    run(player, def.once - 0.1);
    assert.equal(player.active, def.id);
    assert.ok(def.once <= 5, `${def.id} is short`);
    run(player, 1);
    assert.equal(player.active, null, def.id); assert.equal(player.def, null, def.id);
  }
  const player = new P.PosePlayer();
  player.toggle('away');
  run(player, 30);
  assert.equal(player.active, 'away');
});

test('no pose hops or moves the feet; only the bow and the dance turn the torso', () => {
  for (const def of P.POSES) {
    const player = new P.PosePlayer();
    player.toggle(def.id);
    let turn = 0, legs = 0;
    run(player, def.once + 1, { each: (p) => {
      if (!p.body) return;
      assert.equal(p.body.y, 0, def.id); assert.equal(p.body.x, 0, def.id);
      turn = Math.max(turn, p.body.q.angleTo(Q())); legs = Math.max(legs, p.legs.left.w);
    } });
    assert.equal(legs, 0, `${def.id}: legs left alone`);
    assert.equal(turn > 0.01, ['bow', 'dance'].includes(def.id), `${def.id}: torso turned ${turn.toFixed(3)}`);
  }
});

test('no pose moves the mouth: it stays with your voice', () => {
  for (const def of [...P.POSES, P.AWAY]) for (const mouthLevel of [0, 1]) {
    const player = new P.PosePlayer();
    player.toggle(def.id);
    run(player, 5, { pose: tracked({ mouthLevel, talk: 0.3 }), each: (p) => { assert.equal(p.mouthLevel, mouthLevel, def.id); assert.equal(p.talk, 0.3, def.id); } });
  }
});

test('every pose says something with the eyes, and gives them back', () => {
  for (const def of P.POSES) {
    const player = new P.PosePlayer();
    player.toggle(def.id);
    let most = 0;
    run(player, def.once, { each: (p) => { most = Math.max(most, ...Object.values(p.eyes || {}).map(Math.abs)); } });
    assert.ok(most > 0.5, `${def.id}: ${most.toFixed(2)}`);
    const p = run(player, 1.5);
    assert.equal(p.eyes, undefined, def.id); assert.equal(p.lidL, 0, def.id);
  }
});

test('the flex ends with a wink: one eye only', () => {
  const player = new P.PosePlayer();
  player.toggle('flex');
  const p = run(player, 2.55);
  assert.ok(p.lidL > 0.8 && p.lidR < 0.2, `${p.lidL} ${p.lidR}`);
});

test('the clap is a few claps, not an endless one', () => {
  const player = new P.PosePlayer();
  player.toggle('clap');
  let claps = 0, was = false;
  run(player, 10, { each: (p) => { const near = p.arms.left.w > 0.9 && handAt(p, 'left').distanceTo(handAt(p, 'right')) < 4.8; if (near && !was) claps++; was = near; } });
  assert.ok(claps >= 4 && claps <= 6, `${claps} claps`);
});

test('the tracked pose is not changed, and the overlay gets the torso', async () => {
  const { packPose } = await import('../src/sync.js');
  const pose = tracked(), copy = JSON.stringify(pose);
  const player = new P.PosePlayer();
  player.toggle('bow');
  const p = run(player, 1.3, { pose });
  assert.equal(JSON.stringify(pose), copy);
  const sent = JSON.parse(JSON.stringify(packPose({ ...p, talk: 0 }, 1)));
  assert.equal(sent.body.q.length, 4);
  assert.ok(sent.body.q[0] > 0.1, `leaning: ${sent.body.q}`);
});

test('every pose has its own key, and none uses H or C', () => {
  const keys = P.POSES.map((p) => p.key);
  assert.equal(new Set(keys).size, keys.length);
  assert.ok(!keys.includes('h') && !keys.includes('c'));
});
