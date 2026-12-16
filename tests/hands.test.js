const { test } = require('node:test');
const assert = require('node:assert');

const load = () => import('../src/hands.js');

/** 21 hand landmarks: wrist at (cx, cy), knuckles 0.1 above it, fingertips `reach` × further. */
function hand(reach, cx = 0.5, cy = 0.5) {
  const lm = Array.from({ length: 21 }, () => ({ x: cx, y: cy, z: 0 }));
  const fingers = [[5, 8], [9, 12], [13, 16], [17, 20]];
  fingers.forEach(([mcp, tip], i) => {
    const dx = (i - 1.5) * 0.02;
    lm[mcp] = { x: cx + dx, y: cy - 0.1, z: 0 };
    lm[tip] = { x: cx + dx * reach, y: cy - 0.1 * reach, z: 0 };
    lm[mcp + 1] = lm[mcp + 2] = lm[mcp];
  });
  return lm;
}

test('openness is high for an open hand and about 1 for a fist', async () => {
  const { openness } = await load();
  assert.ok(openness(hand(2)) > 1.7);
  assert.ok(openness(hand(1)) < 1.15);
});

test('HandGate closes below the threshold and opens only above threshold + 0.25', async () => {
  const { HandGate } = await load();
  const g = new HandGate();
  assert.strictEqual(g.update(1.8, 0, 1.3), false);
  assert.strictEqual(g.update(1.2, 0.1, 1.3), true);
  assert.strictEqual(g.update(1.45, 0.2, 1.3), true, 'inside the margin: stays closed');
  assert.strictEqual(g.update(1.6, 0.3, 1.3), false);
});

test('HandGate holds the state for 0.4 s when the hand disappears', async () => {
  const { HandGate } = await load();
  const g = new HandGate();
  g.update(1.0, 0, 1.3);
  assert.strictEqual(g.update(null, 0.3, 1.3), true);
  assert.strictEqual(g.update(null, 0.5, 1.3), false);
});

test('handSide uses the nearest visible pose wrist, with the same mirroring as the arms', async () => {
  const { handSide } = await load();
  const { personSideFor } = await import('../src/arms.js');
  const pose = Array.from({ length: 33 }, () => ({ x: 0.5, y: 0.5, visibility: 1 }));
  pose[15] = { x: 0.8, y: 0.6, visibility: 1 };   // the person's left wrist (right side of the raw image)
  pose[16] = { x: 0.2, y: 0.6, visibility: 1 };
  for (const mirror of [false, true]) {
    const side = handSide(hand(1, 0.78, 0.6), pose, { mirror, minVisibility: 0.5 });
    assert.strictEqual(personSideFor(side, mirror), 'left', `mirror ${mirror}`);
  }
});

test('without a visible wrist, the half of the image decides', async () => {
  const { handSide } = await load();
  const opts = (mirror) => ({ mirror, minVisibility: 0.5 });
  const a = handSide(hand(1, 0.8), null, opts(false));
  const b = handSide(hand(1, 0.2), null, opts(false));
  assert.notStrictEqual(a, b);
  assert.strictEqual(handSide(hand(1, 0.8), null, opts(true)), b, 'mirroring swaps the sides');
  const hidden = Array.from({ length: 33 }, () => ({ x: 0.5, y: 0.5, visibility: 0.1 }));
  assert.strictEqual(handSide(hand(1, 0.8), hidden, opts(false)), a);
});

test('HandTracker reports each side, closed and seen', async () => {
  const { HandTracker } = await load();
  const t = new HandTracker();
  const settings = { tracking: { mirror: false }, arms: { minVisibility: 0.5 }, items: { handThreshold: 1.3 } };
  let r = t.update([{ landmarks: hand(1, 0.8), score: 0.9 }], null, settings, 0);
  const side = Object.keys(r).find((k) => r[k].seen);
  assert.ok(side);
  assert.strictEqual(r[side].closed, true);
  const other = side === 'left' ? 'right' : 'left';
  assert.deepStrictEqual(r[other], { closed: false, seen: false });
  r = t.update([{ landmarks: hand(2, 0.8), score: 0.9 }], null, settings, 0.1);
  assert.strictEqual(r[side].closed, false);
});

test('two hands never share one side when only one wrist is visible', async () => {
  const { HandTracker } = await load();
  const t = new HandTracker();
  const settings = { tracking: { mirror: false }, arms: { minVisibility: 0.5 }, items: { handThreshold: 1.3 } };
  const pose = [];
  pose[15] = { x: 0.8, y: 0.5, visibility: 0.9 };   // the person's left wrist, visible
  pose[16] = { x: 0.2, y: 0.5, visibility: 0.1 };   // the right one, at the edge of the frame
  const r = t.update([{ landmarks: hand(1, 0.8), score: 0.6 }, { landmarks: hand(2, 0.2), score: 0.9 }], pose, settings, 0);
  assert.strictEqual(r.left.seen && r.right.seen, true, JSON.stringify(r));
  assert.strictEqual([r.left.closed, r.right.closed].filter(Boolean).length, 1);
});

test("someone else's hand does not open or close yours", async () => {
  const { HandTracker } = await load();
  const settings = { tracking: { mirror: false }, arms: { minVisibility: 0.5 }, items: { handThreshold: 1.3 } };
  const pose = Array.from({ length: 33 }, () => ({ x: 0.5, y: 0.5, visibility: 1, presence: 1 }));
  pose[15] = { x: 0.7, y: 0.6, visibility: 1, presence: 1 }; pose[16] = { x: 0.4, y: 0.6, visibility: 1, presence: 1 };
  const seen = (r) => r.left.seen || r.right.seen;
  assert.ok(!seen(new HandTracker().update([{ landmarks: hand(1, 0.05, 0.3), score: 0.9 }], pose, settings, 0)));
  assert.ok(seen(new HandTracker().update([{ landmarks: hand(1, 0.72, 0.62), score: 0.9 }], pose, settings, 0)));
  pose[16].visibility = 0.1;
  assert.ok(seen(new HandTracker().update([{ landmarks: hand(1, 0.05, 0.3), score: 0.9 }], pose, settings, 0)), 'a wrist is hidden: it could be yours');
});
