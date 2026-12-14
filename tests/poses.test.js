// Built-in poses (src/poses.js): every pose points the arms where it says, blends in and out,
// and leaves the tracked pose alone. Ported from the original project's scripts/check-poses.mjs.
const { test } = require('node:test');
const assert = require('node:assert/strict');

test('built-in poses aim the arms, blend in and out, and do not touch the tracked pose', async () => {
  const THREE = await import('three');
  const { POSES, aim, PosePlayer } = await import('../src/poses.js');
  const DOWN = new THREE.Vector3(0, -1, 0);
  const q = new THREE.Quaternion(), qe = new THREE.Quaternion();
  const close = (a, b, what) => assert.ok(a.distanceTo(b) < 1e-4, `${what}: got ${a.toArray()}, want ${b.toArray()}`);
  for (const p of POSES) {
    for (const t of [0, 0.3, 1.7]) {
      const { upper, fore } = p.right(t);
      aim(upper, fore, true, q, qe);
      close(DOWN.clone().applyQuaternion(q), upper.clone().normalize(), `${p.id} upper arm`);
      close(DOWN.clone().applyQuaternion(qe).applyQuaternion(q), fore.clone().normalize(), `${p.id} forearm`);
      aim(upper, fore, false, q, qe);
      assert.ok(Number.isFinite(q.x) && qe.equals(new THREE.Quaternion()), `${p.id} no-elbow arm`);
    }
  }
  // Switching a pose on, then off, blends in and fully out.
  const player = new PosePlayer();
  const settings = { tracking: { bodyFollow: 0.3 }, model: { elbows: true } };
  const pose = () => ({ headYaw: 0, headRoll: 0, lean: 0, mouthLevel: 0, arms: { left: { q: new THREE.Quaternion(), qe: new THREE.Quaternion(), w: 0 }, right: { q: new THREE.Quaternion(), qe: new THREE.Quaternion(), w: 0 } } });
  player.toggle('behindHead');
  let p;
  for (let i = 0; i < 30; i++) p = player.apply(pose(), settings, 1 / 60, i / 60);
  assert.equal(p.arms.left.w, 1); assert.equal(p.arms.right.w, 1); assert.equal(p.mouthLevel, 2);
  player.toggle('behindHead');
  for (let i = 0; i < 30; i++) p = player.apply(pose(), settings, 1 / 60, i / 60);
  assert.equal(p.arms.left.w, 0); assert.equal(p.mouthLevel, 0); assert.equal(player.def, null);
  // The tracked pose is the filter's state, reused every frame: a pose must not change it.
  const tracked = pose();
  player.toggle('wave');
  for (let i = 0; i < 60; i++) p = player.apply(tracked, settings, 1 / 60, i / 60);
  assert.equal(tracked.headRoll, 0);
  assert.ok(Math.abs(p.headRoll + 0.15) < 1e-9, `wave head tilt ${p.headRoll}`);
});
