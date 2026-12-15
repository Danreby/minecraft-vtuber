// The tracked body must belong to the tracked face.
const { test } = require('node:test');
const assert = require('node:assert');

const face = (x, y, w = 0.1) => Array.from({ length: 10 }, (_, i) => ({ x: x + w * ((i % 5) / 4 - 0.5), y: y + 1.4 * w * ((i % 2) - 0.5) }));
const body = (x, y) => {
  const image = Array.from({ length: 33 }, () => ({ x, y: y + 0.4, visibility: 1 }));
  image[0] = { x, y, visibility: 1 }; image[11] = { x: x + 0.13, y: y + 0.2, visibility: 1 }; image[12] = { x: x - 0.13, y: y + 0.2, visibility: 1 };
  return { image, world: image };
};
const make = async () => new (await import('../src/body-owner.js')).BodyOwner();

test('the body under the face is kept, someone else\'s is not', async () => {
  const o = await make(), me = body(0.75, 0.25), other = body(0.28, 0.28);
  assert.equal(o.pick([me], face(0.75, 0.26), 0), me);
  const p = await make();
  assert.equal(p.pick([other], face(0.75, 0.26), 0), null);
  assert.equal(p.pick([other, me], face(0.75, 0.26), 66), me);
});

test('asks for more bodies while the wrong one is tracked, and goes back once alone', async () => {
  const o = await make(), me = body(0.75, 0.25), other = body(0.28, 0.28), f = face(0.75, 0.26);
  let t = 0;
  assert.equal(o.wanted, 1);
  for (let i = 0; i < 5; i++) o.pick([other], f, t += 66);
  assert.equal(o.wanted, 2);
  for (let i = 0; i < 300; i++) o.pick([other, me], f, t += 66);
  assert.equal(o.wanted, 2, 'the other person is still there');
  for (let i = 0; i < 300; i++) o.pick([me], f, t += 66);
  assert.equal(o.wanted, 1);
});

test('no face: only the body already known to be yours goes on', async () => {
  const o = await make(), other = body(0.28, 0.28);
  assert.equal(o.pick([body(0.75, 0.25)], null, 0), null, 'never matched a face');
  o.pick([body(0.75, 0.25)], face(0.75, 0.26), 66);
  let last; for (let i = 0; i < 50; i++) last = o.pick([body(0.75 - i * 0.004, 0.25)], null, 132 + i * 66);
  assert.ok(last, 'looking away, same body');
  assert.equal(o.pick([other], null, 4000), null);
  assert.equal(o.pick([body(0.55, 0.25)], null, 9000), null, 'left for seconds, then something is there');
});

test('a glitch of the face tracker does not drop your body', async () => {
  const o = await make(), me = body(0.5, 0.25);
  o.pick([me], face(0.5, 0.26), 0);
  assert.ok(o.pick([me], face(0.1, 0.8), 66));
  let r; for (let i = 2; i < 12; i++) r = o.pick([me], face(0.1, 0.8), i * 66);
  assert.equal(r, null, 'but a face that stays elsewhere wins');
});

test('reset forgets everything; switched off, the first body is used', async () => {
  const o = await make(), other = body(0.28, 0.28);
  for (let i = 0; i < 9; i++) o.pick([other], face(0.75, 0.26), i * 66);
  o.reset();
  assert.equal(o.wanted, 1);
  assert.equal(o.pick([other], face(0.75, 0.26), 0, false), other);
  assert.equal(o.pick([], face(0.75, 0.26), 0), null);
});
