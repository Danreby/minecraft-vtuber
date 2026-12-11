// While no arm (or other body part) is in view, the body tracker runs rarely, so the face gets the
// whole tracking budget. As soon as something shows up again it goes back to the chosen rate.
const { test } = require('node:test');
const assert = require('node:assert');

test('keeps the chosen rate while the body is in view', async () => {
  const { BodyPacer } = await import('../src/body-pacer.js');
  const p = new BodyPacer();
  for (let t = 0; t < 5000; t += 33) assert.strictEqual(p.update(t, true, 2), 2);
});

test('slows down after the body has been out of view for a while, and comes back at once', async () => {
  const { BodyPacer, IDLE_EVERY } = await import('../src/body-pacer.js');
  const p = new BodyPacer();
  p.update(0, true, 2);
  assert.strictEqual(p.update(500, false, 2), 2, 'too eager: a missed frame or two is not "gone"');
  assert.strictEqual(p.update(2000, false, 2), IDLE_EVERY);
  assert.ok(IDLE_EVERY >= 5 && IDLE_EVERY <= 8, 'still checks a few times a second');
  assert.strictEqual(p.update(2100, true, 2), 2);
});

test('never runs the body more often than chosen, even when idle', async () => {
  const { BodyPacer, IDLE_EVERY } = await import('../src/body-pacer.js');
  const p = new BodyPacer();
  assert.strictEqual(p.update(5000, false, IDLE_EVERY + 3), IDLE_EVERY + 3);
});
