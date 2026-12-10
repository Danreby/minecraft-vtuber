const { test } = require('node:test');
const assert = require('node:assert');

test('packPose sends the hand state to the overlay', async () => {
  const { packPose } = await import('../src/sync.js');
  const q = { toArray: () => [0, 0, 0, 1] };
  const arm = { q, qe: q, w: 1, seen: true };
  const m = packPose({
    headYaw: 0, headPitch: 0, headRoll: 0, lean: 0, blinkL: false, blinkR: false, mouthLevel: 0, talk: 0,
    arms: { left: arm, right: arm },
    hands: { left: { closed: true, seen: true }, right: { closed: false, seen: false } },
  });
  assert.deepStrictEqual(m.hands, { left: { closed: true, seen: true }, right: { closed: false, seen: false } });
});
